import Foundation
import Network

private let appReturn = "openbot://mcp-sign-in"
private let maxHeadBytes = 16 * 1024
private let maxPeers = 8
private let readTimeout: TimeInterval = 10
private let lifetime: TimeInterval = 10 * 60
private let closeTimeout: TimeInterval = 1
private let headEnd = Data("\r\n\r\n".utf8)

struct SignInReturnTarget {
  let port: UInt16
  let path: String
  let state: String

  init?(port: Int, path: String, state: String) {
    guard let port = UInt16(exactly: port), port != 0, path.hasPrefix("/"), !state.isEmpty else { return nil }
    self.port = port
    self.path = path
    self.state = state
  }

  func appAddress(forHead head: Data) -> String? {
    guard let text = String(data: head, encoding: .ascii),
      let requestLine = text.components(separatedBy: "\r\n").first
    else { return nil }
    let parts = requestLine.split(separator: " ", omittingEmptySubsequences: false)
    guard parts.count == 3, parts[0] == "GET", parts[2] == "HTTP/1.1" || parts[2] == "HTTP/1.0" else { return nil }
    guard parts[1].utf8.allSatisfy({ (0x21...0x7e).contains($0) }) else { return nil }
    let target = parts[1].split(separator: "?", maxSplits: 1, omittingEmptySubsequences: false)
    guard target.count == 2, target[0] == path, firstState(in: target[1]) == state else { return nil }
    return "\(appReturn)?\(target[1])"
  }

  private func firstState(in query: Substring) -> String? {
    for field in query.split(separator: "&") {
      let pair = field.split(separator: "=", maxSplits: 1, omittingEmptySubsequences: false)
      guard pair.count == 2, decoded(pair[0]) == "state" else { continue }
      return decoded(pair[1])
    }
    return nil
  }

  private func decoded(_ value: Substring) -> String? {
    value.replacingOccurrences(of: "+", with: " ").removingPercentEncoding
  }
}

final class SignInReturnServer {
  private let queue: DispatchQueue
  private var listener: NWListener?
  private var closing: [ObjectIdentifier: NWListener] = [:]
  private var listenOnceClosed: (() -> Void)?
  private var peers: [ObjectIdentifier: NWConnection] = [:]
  private var expiry: DispatchWorkItem?
  private var started: ((Bool) -> Void)?

  init(queue: DispatchQueue) {
    self.queue = queue
  }

  func start(_ target: SignInReturnTarget, completion: @escaping (Bool) -> Void) {
    stop()
    started = completion
    guard !closing.isEmpty else {
      listen(target)
      return
    }
    listenOnceClosed = { [weak self] in self?.listen(target) }
  }

  private func listen(_ target: SignInReturnTarget) {
    let parameters = NWParameters.tcp
    parameters.allowLocalEndpointReuse = true
    parameters.includePeerToPeer = false
    guard let port = NWEndpoint.Port(rawValue: target.port) else {
      settle(false)
      return
    }
    parameters.requiredLocalEndpoint = .hostPort(host: .ipv4(.loopback), port: port)
    guard let listener = try? NWListener(using: parameters) else {
      settle(false)
      return
    }
    self.listener = listener
    listener.stateUpdateHandler = { [weak self, weak listener] state in
      guard let self, let listener, self.listener === listener else { return }
      switch state {
      case .ready:
        self.settle(true)
      case .waiting, .failed, .cancelled:
        self.stop()
      default:
        break
      }
    }
    listener.newConnectionHandler = { [weak self, weak listener] connection in
      guard let self, let listener, self.listener === listener, self.peers.count < maxPeers else {
        connection.cancel()
        return
      }
      self.accept(connection, for: target)
    }
    let expiry = DispatchWorkItem { [weak self] in self?.stop() }
    self.expiry = expiry
    queue.asyncAfter(deadline: .now() + lifetime, execute: expiry)
    listener.start(queue: queue)
  }

  func stop() {
    stopListening()
    for peer in peers.values { peer.cancel() }
    peers.removeAll()
    settle(false)
  }

  private func stopListening() {
    expiry?.cancel()
    expiry = nil
    listenOnceClosed = nil
    guard let listener else { return }
    self.listener = nil
    let id = ObjectIdentifier(listener)
    closing[id] = listener
    listener.stateUpdateHandler = { [weak self] state in
      if case .cancelled = state { self?.closed(id) }
    }
    queue.asyncAfter(deadline: .now() + closeTimeout) { [weak self] in self?.closed(id) }
    listener.cancel()
  }

  private func closed(_ id: ObjectIdentifier) {
    guard closing.removeValue(forKey: id) != nil, closing.isEmpty else { return }
    let listen = listenOnceClosed
    listenOnceClosed = nil
    listen?()
  }

  private func settle(_ listening: Bool) {
    let completion = started
    started = nil
    completion?(listening)
  }

  private func accept(_ peer: NWConnection, for target: SignInReturnTarget) {
    peers[ObjectIdentifier(peer)] = peer
    peer.stateUpdateHandler = { [weak self, weak peer] state in
      guard let self, let peer else { return }
      switch state {
      case .failed, .cancelled: self.drop(peer)
      default: break
      }
    }
    queue.asyncAfter(deadline: .now() + readTimeout) { [weak self, weak peer] in
      if let peer { self?.drop(peer) }
    }
    peer.start(queue: queue)
    read(peer, Data(), for: target)
  }

  private func read(_ peer: NWConnection, _ received: Data, for target: SignInReturnTarget) {
    peer.receive(minimumIncompleteLength: 1, maximumLength: 4096) { [weak self] data, _, ended, error in
      guard let self, self.peers[ObjectIdentifier(peer)] === peer else { return }
      let head = received + (data ?? Data())
      if let end = head.range(of: headEnd), end.lowerBound <= maxHeadBytes {
        self.answer(peer, target.appAddress(forHead: head[..<end.lowerBound]))
      } else if ended || error != nil || head.count > maxHeadBytes {
        self.drop(peer)
      } else {
        self.read(peer, head, for: target)
      }
    }
  }

  private func answer(_ peer: NWConnection, _ appAddress: String?) {
    var lines = ["HTTP/1.1 404 Not Found"]
    if let appAddress {
      stopListening()
      for other in Array(peers.values) where other !== peer { drop(other) }
      lines = ["HTTP/1.1 303 See Other", "Location: \(appAddress)"]
    }
    lines += ["Cache-Control: no-store", "Referrer-Policy: no-referrer", "Content-Length: 0", "Connection: close"]
    let response = Data((lines.joined(separator: "\r\n") + "\r\n\r\n").utf8)
    peer.send(content: response, contentContext: .finalMessage, isComplete: true, completion: .contentProcessed { [weak self] _ in
      self?.drop(peer)
    })
  }

  private func drop(_ peer: NWConnection) {
    guard peers.removeValue(forKey: ObjectIdentifier(peer)) != nil else { return }
    peer.cancel()
  }
}
