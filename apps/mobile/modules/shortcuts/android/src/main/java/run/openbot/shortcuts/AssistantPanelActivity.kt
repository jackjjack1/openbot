package run.openbot.shortcuts

import android.animation.ValueAnimator
import android.app.KeyguardManager
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.os.Bundle
import android.util.Base64
import android.view.View
import android.view.ViewGroup
import android.view.ViewTreeObserver
import android.view.WindowManager
import android.widget.FrameLayout
import androidx.activity.addCallback
import androidx.core.animation.doOnEnd
import androidx.core.view.isEmpty
import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import java.io.ByteArrayOutputStream
import java.lang.ref.WeakReference
import run.openbot.car.HeadlessReact

internal const val PANEL = "showPanel"
internal const val SCREENSHOT = "offerScreenshot"
internal val Context.assistantSettings get() = getSharedPreferences("openbot.assistant", Context.MODE_PRIVATE)

internal fun Context.openAgent() {
  startActivity(Intent(Intent.ACTION_ASSIST)
    .setClassName(packageName, "${packageName}.MainActivity")
    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_NO_USER_ACTION))
}

class AssistantPanelActivity : ReactActivity() {
  private var gesture: String? = null
  @Volatile private var image: Bitmap? = null
  @Volatile private var closing = false
  private val fade = ValueAnimator.ofFloat(0f, 1f).apply {
    duration = 180L
    addUpdateListener { setPanelAlpha(it.animatedValue as Float) }
  }

  companion object {
    @Volatile private var active = WeakReference<AssistantPanelActivity>(null)

    fun current() = active.get()?.takeUnless { it.isFinishing || it.isDestroyed }
  }

  override fun getMainComponentName() = "OpenBotAssistantPanel"

  override fun createReactActivityDelegate(): ReactActivityDelegate =
    object : ReactActivityDelegate(this, mainComponentName) {
      override fun getLaunchOptions() = Bundle().apply {
        putString("gesture", gesture)
        putBoolean("hasScreenshot", image != null)
      }

      override fun loadApp(appKey: String?) {
        if (closing || isFinishing || isDestroyed) return
        if (gesture == null || !authorized()) return finish()
        super.loadApp(appKey)
        val root = this@AssistantPanelActivity.reactDelegate?.reactRootView ?: return finish()
        attachPanel(root)
      }
    }

  override fun onCreate(savedInstanceState: Bundle?) {
    window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
    setPanelAlpha(0f)
    gesture = AssistantGesture.deliver(intent)
    image = gesture?.let { AssistantGesture.takeImage(it) }
    active = WeakReference(this)
    super.onCreate(null)
    onBackPressedDispatcher.addCallback(this) { dismissPanel() }
  }

  private fun attachPanel(root: ViewGroup) {
    root.viewTreeObserver.addOnPreDrawListener(object : ViewTreeObserver.OnPreDrawListener {
      override fun onPreDraw(): Boolean {
        if (root.isEmpty()) return true
        root.viewTreeObserver.removeOnPreDrawListener(this)
        if (!closing && !isFinishing) fade.start()
        return true
      }
    })
    val workspace = FrameLayout(this).apply {
      alpha = 0f
      importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
      descendantFocusability = ViewGroup.FOCUS_BLOCK_DESCENDANTS
    }
    findViewById<ViewGroup>(android.R.id.content).addView(workspace, 0)
    HeadlessReact.assistantHost(workspace)
  }

  private fun authorized() =
    getSystemService(KeyguardManager::class.java)?.isKeyguardLocked == false && assistantActive()

  fun owns(id: String) = !closing && gesture == id && current() === this && authorized()

  private fun setPanelAlpha(value: Float) {
    window.attributes = window.attributes.apply { alpha = value }
  }

  fun dismissPanel(openChat: Boolean = false) {
    if (closing || isFinishing) return
    closing = true
    discardScreenshot()
    AssistantGesture.cancel()
    fun complete() {
      if (openChat && authorized()) openAgent()
      finish()
    }
    if (window.attributes.alpha == 0f) {
      fade.cancel()
      return complete()
    }
    fade.doOnEnd { complete() }
    fade.reverse()
  }

  fun discardScreenshot() {
    image = null
  }

  fun screenshot(id: String): Map<String, Any>? {
    if (!owns(id) || !assistantSettings.getBoolean(SCREENSHOT, false)) return null
    val original = image ?: return null
    image = null
    val scale = minOf(1f, 1600f / maxOf(original.width, original.height))
    val preview = Bitmap.createScaledBitmap(original,
      (original.width * scale).toInt().coerceAtLeast(1),
      (original.height * scale).toInt().coerceAtLeast(1), true)
    val bytes = ByteArrayOutputStream()
    if (!preview.compress(Bitmap.CompressFormat.JPEG, 88, bytes) || !owns(id)) return null
    return mapOf("base64" to Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP),
      "size" to bytes.size(), "width" to preview.width, "height" to preview.height)
  }

  @Suppress("OVERRIDE_DEPRECATION")
  override fun onBackPressed() {
    dismissPanel()
  }

  override fun onStop() {
    fade.removeAllListeners()
    fade.cancel()
    super.onStop()
    discardScreenshot()
    if (!isChangingConfigurations && !isFinishing) finish()
  }

  override fun onDestroy() {
    image = null
    if (active.get() === this) {
      active.clear()
      AssistantGesture.cancel()
      HeadlessReact.assistantHost(null)
    }
    super.onDestroy()
  }
}
