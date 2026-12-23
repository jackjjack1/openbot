package run.openbot.signinreturn

import java.io.ByteArrayOutputStream
import java.io.IOException
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.URLDecoder
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread

private const val APP_RETURN = "openbot://mcp-sign-in"
private const val MAX_HEAD_BYTES = 16 * 1024
private const val MAX_PEERS = 8
private const val READ_TIMEOUT_MS = 10_000L
private const val LIFETIME_MS = 10 * 60_000L
private val HTTP_VERSIONS = setOf("HTTP/1.1", "HTTP/1.0")

internal class SignInReturnTarget(val port: Int, private val path: String, private val state: String) {
  init {
    require(port in 1..65_535 && path.startsWith("/") && state.isNotEmpty())
  }

  fun appAddress(head: String): String? {
    val parts = head.substringBefore("\r\n").split(' ')
    if (parts.size != 3 || parts[0] != "GET" || parts[2] !in HTTP_VERSIONS) return null
    if (parts[1].any { it !in '!'..'~' } || '?' !in parts[1]) return null
    val query = parts[1].substringAfter('?')
    if (parts[1].substringBefore('?') != path || firstState(query) != state) return null
    return "$APP_RETURN?$query"
  }

  private fun firstState(query: String): String? =
    query
      .split('&')
      .firstOrNull { '=' in it && decoded(it.substringBefore('=')) == "state" }
      ?.let { decoded(it.substringAfter('=')) }

  private fun decoded(value: String): String? =
    try {
      URLDecoder.decode(value, "UTF-8")
    } catch (error: IllegalArgumentException) {
      null
    }
}

internal class SignInReturnServer {
  private val lock = Any()
  private val peers = mutableSetOf<Socket>()
  private var listener: ServerSocket? = null

  fun start(target: SignInReturnTarget) {
    synchronized(lock) {
      stop()
      val server = ServerSocket()
      try {
        server.reuseAddress = true
        server.bind(InetSocketAddress(InetAddress.getByName("127.0.0.1"), target.port))
      } catch (error: IOException) {
        closeQuietly(server)
        throw error
      }
      listener = server
      thread(isDaemon = true, name = "openbot-sign-in-return") { acceptUntilExpired(server, target) }
    }
  }

  fun stop() {
    synchronized(lock) {
      listener?.let(::closeQuietly)
      listener = null
      peers.forEach(::closeQuietly)
      peers.clear()
    }
  }

  private fun acceptUntilExpired(server: ServerSocket, target: SignInReturnTarget) {
    val end = after(LIFETIME_MS)
    try {
      while (true) {
        server.soTimeout = remainingMs(end)
        val peer = server.accept()
        val taken = synchronized(lock) { listener === server && peers.size < MAX_PEERS && peers.add(peer) }
        if (taken) {
          thread(isDaemon = true, name = "openbot-sign-in-return-peer") { serve(server, peer, target) }
        } else {
          closeQuietly(peer)
        }
      }
    } catch (error: IOException) {
      synchronized(lock) { if (listener === server) stop() }
    }
  }

  private fun serve(server: ServerSocket, peer: Socket, target: SignInReturnTarget) {
    try {
      val appAddress = target.appAddress(readHead(peer))
      if (appAddress != null && !claim(server, peer)) return
      peer.getOutputStream().run {
        write(response(appAddress).toByteArray(Charsets.US_ASCII))
        flush()
      }
      peer.shutdownOutput()
    } catch (error: IOException) {
      return
    } finally {
      synchronized(lock) { peers.remove(peer) }
      closeQuietly(peer)
    }
  }

  private fun claim(server: ServerSocket, peer: Socket): Boolean =
    synchronized(lock) {
      if (listener !== server) return false
      peers.remove(peer)
      stop()
      true
    }

  private fun response(appAddress: String?): String {
    val first =
      if (appAddress == null) {
        listOf("HTTP/1.1 404 Not Found")
      } else {
        listOf("HTTP/1.1 303 See Other", "Location: $appAddress")
      }
    val rest = listOf("Cache-Control: no-store", "Referrer-Policy: no-referrer", "Content-Length: 0", "Connection: close")
    return (first + rest).joinToString("\r\n", postfix = "\r\n\r\n")
  }

  private fun readHead(peer: Socket): String {
    val end = after(READ_TIMEOUT_MS)
    val input = peer.getInputStream()
    val head = ByteArrayOutputStream()
    val chunk = ByteArray(4096)
    while (true) {
      peer.soTimeout = remainingMs(end)
      val count = input.read(chunk)
      if (count < 0) throw IOException("The request ended early")
      head.write(chunk, 0, count)
      val text = head.toString("ISO-8859-1")
      val headEnd = text.indexOf("\r\n\r\n")
      if (headEnd in 0..MAX_HEAD_BYTES) return text.substring(0, headEnd)
      if (head.size() > MAX_HEAD_BYTES) throw IOException("The request is too large")
    }
  }

  private fun after(milliseconds: Long): Long = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(milliseconds)

  private fun remainingMs(end: Long): Int {
    val left = TimeUnit.NANOSECONDS.toMillis(end - System.nanoTime())
    if (left <= 0) throw IOException("The time is over")
    return left.toInt()
  }

  private fun closeQuietly(socket: java.io.Closeable) {
    try {
      socket.close()
    } catch (error: IOException) {
      return
    }
  }
}
