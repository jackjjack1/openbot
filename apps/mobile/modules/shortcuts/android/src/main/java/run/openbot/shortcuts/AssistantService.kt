package run.openbot.shortcuts

import android.app.Activity
import android.app.KeyguardManager
import android.app.role.RoleManager
import android.content.ActivityNotFoundException
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.graphics.Bitmap
import android.os.BadParcelableException
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.RemoteException
import android.os.SystemClock
import android.provider.Settings
import android.service.voice.VoiceInteractionService
import android.service.voice.VoiceInteractionSession
import android.service.voice.VoiceInteractionSessionService
import android.speech.RecognitionService
import android.speech.SpeechRecognizer
import java.util.UUID

private const val GESTURE_EXTRA = "run.openbot.shortcuts.GESTURE"
private const val GESTURE_LIMIT_MS = 15_000L

internal fun Context.assistantAvailable(): Boolean =
  Build.VERSION.SDK_INT < Build.VERSION_CODES.Q ||
    getSystemService(RoleManager::class.java)?.isRoleAvailable(RoleManager.ROLE_ASSISTANT) == true

internal fun Context.assistantSelected(): Boolean {
  if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
    return getSystemService(RoleManager::class.java)?.isRoleHeld(RoleManager.ROLE_ASSISTANT) == true
  }
  val name = Settings.Secure.getString(contentResolver, "assistant") ?: return false
  return ComponentName.unflattenFromString(name)?.packageName == packageName
}

internal fun Context.assistantActive(): Boolean =
  assistantSelected() && VoiceInteractionService.isActiveService(this, ComponentName(this, AssistantService::class.java))

internal object AssistantGesture {
  private var id: String? = null
  private var image: Bitmap? = null
  private var deadline = 0L
  private var delivered = false

  @Synchronized
  fun issue(screenshot: Bitmap?): String {
    image = screenshot
    delivered = false
    deadline = SystemClock.elapsedRealtime() + GESTURE_LIMIT_MS
    val next = UUID.randomUUID().toString()
    id = next
    Handler(Looper.getMainLooper()).postDelayed({ expire(next) }, GESTURE_LIMIT_MS)
    return next
  }

  @Synchronized
  private fun expire(candidate: String) {
    if (candidate == id) cancel()
  }

  @Synchronized
  fun takeImage(candidate: String): Bitmap? =
    if (candidate == id) image.also { image = null } else null

  @Synchronized
  fun deliver(intent: Intent): String? {
    val current = id ?: return null
    if (delivered || SystemClock.elapsedRealtime() >= deadline) return null
    return try {
      if (intent.getStringExtra(GESTURE_EXTRA) != current) return null
      delivered = true
      current
    } catch (_: BadParcelableException) {
      null
    }
  }

  @Synchronized
  fun onBackground() {
    if (delivered) cancel()
  }

  @Synchronized
  fun cancel() {
    id = null
    image = null
  }

  @Synchronized
  fun take(context: Context, candidate: String): Boolean {
    if (!delivered || candidate != id) return false
    id = null
    return SystemClock.elapsedRealtime() < deadline &&
      context.getSystemService(KeyguardManager::class.java)?.isKeyguardLocked == false &&
      context.assistantActive()
  }
}

class AssistantService : VoiceInteractionService() {
  private val changed = SharedPreferences.OnSharedPreferenceChangeListener { _, _ -> updateContext() }

  override fun onReady() {
    super.onReady()
    assistantSettings.registerOnSharedPreferenceChangeListener(changed)
    updateContext()
  }

  private fun updateContext() {
    val enabled = assistantSettings.getBoolean(PANEL, true) && assistantSettings.getBoolean(SCREENSHOT, false)
    setDisabledShowContext(if (enabled) 0 else
      VoiceInteractionSession.SHOW_WITH_ASSIST or VoiceInteractionSession.SHOW_WITH_SCREENSHOT)
  }

  override fun onShutdown() {
    assistantSettings.unregisterOnSharedPreferenceChangeListener(changed)
    AssistantGesture.cancel()
    AssistantPanelActivity.current()?.finish()
    super.onShutdown()
  }
}

class AssistantSessionService : VoiceInteractionSessionService() {
  override fun onNewSession(args: Bundle?): VoiceInteractionSession = AssistantSession(this)
}

private class AssistantSession(context: Context) : VoiceInteractionSession(context) {
  private val handler = Handler(Looper.getMainLooper())
  private var waiting = false
  private val timeout = Runnable { completeScreenshot(null) }

  override fun onCreate() {
    super.onCreate()
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) setUiEnabled(false)
  }

  override fun onShow(args: Bundle?, showFlags: Int) {
    super.onShow(args, showFlags)
    waiting = false
    handler.removeCallbacks(timeout)
    if (AssistantPanelActivity.current() != null) {
      handler.post { finish() }
      return
    }
    AssistantGesture.cancel()
    val source = showFlags and (SHOW_SOURCE_ASSIST_GESTURE or SHOW_SOURCE_PUSH_TO_TALK)
    val fromApp = showFlags and (SHOW_SOURCE_APPLICATION or SHOW_SOURCE_ACTIVITY) != 0
    val trusted = source != 0 && !fromApp &&
      context.getSystemService(KeyguardManager::class.java)?.isKeyguardLocked == false
    val panel = trusted && context.assistantSettings.getBoolean(PANEL, true)
    if (panel && showFlags and SHOW_WITH_SCREENSHOT != 0 && context.assistantSettings.getBoolean(SCREENSHOT, false)) {
      waiting = true
      handler.postDelayed(timeout, 450)
    } else {
      launch(trusted, panel, null)
    }
  }

  override fun onHandleScreenshot(screenshot: Bitmap?) = completeScreenshot(screenshot)

  private fun completeScreenshot(screenshot: Bitmap?) {
    if (!waiting) return
    waiting = false
    handler.removeCallbacks(timeout)
    launch(true, true, screenshot)
  }

  override fun onHide() {
    waiting = false
    handler.removeCallbacks(timeout)
    super.onHide()
  }

  private fun launch(trusted: Boolean, panel: Boolean, screenshot: Bitmap?) {
    val activity = if (panel) AssistantPanelActivity::class.java else AssistantActivity::class.java
    val intent = Intent(context, activity)
    if (panel) intent.addFlags(Intent.FLAG_ACTIVITY_NO_ANIMATION)
    if (trusted) intent.putExtra(GESTURE_EXTRA, AssistantGesture.issue(screenshot))
    try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        startAssistantActivity(intent)
      } else {
        context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      }
    } catch (_: ActivityNotFoundException) {
      AssistantGesture.cancel()
    } catch (_: SecurityException) {
      AssistantGesture.cancel()
    } finally {
      handler.post { finish() }
    }
  }
}

class AssistantActivity : Activity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    if (savedInstanceState == null) {
      val open = Intent(Intent.ACTION_ASSIST)
        .setClassName(packageName, "${packageName}.MainActivity")
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
      intent.getStringExtra(GESTURE_EXTRA)?.let { open.putExtra(GESTURE_EXTRA, it) }
      startActivity(open)
    }
    finish()
  }
}

class AssistantRecognitionService : RecognitionService() {
  override fun onStartListening(recognizerIntent: Intent?, listener: Callback) {
    try {
      listener.error(SpeechRecognizer.ERROR_CLIENT)
    } catch (_: RemoteException) {
    }
  }

  override fun onCancel(listener: Callback?) = Unit
  override fun onStopListening(listener: Callback?) = Unit
}
