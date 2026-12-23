package run.openbot.signinreturn

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class SignInReturnModule : Module() {
  private val server = SignInReturnServer()

  override fun definition() =
    ModuleDefinition {
      Name("OpenBotSignInReturn")

      AsyncFunction("start") { port: Int, path: String, state: String ->
        server.start(SignInReturnTarget(port, path, state))
      }

      AsyncFunction("stop") { server.stop() }

      OnDestroy { server.stop() }
    }
}
