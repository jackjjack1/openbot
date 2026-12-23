import ExpoModulesCore
import Foundation

final class SignInReturnListenException: Exception, @unchecked Sendable {
  override var reason: String {
    "OpenBot could not listen for the sign-in return"
  }
}

public class SignInReturnModule: Module {
  private let queue = DispatchQueue(label: "run.openbot.signinreturn", qos: .userInitiated)
  private lazy var server = SignInReturnServer(queue: queue)

  public func definition() -> ModuleDefinition {
    Name("OpenBotSignInReturn")

    AsyncFunction("start") { (port: Int, path: String, state: String, promise: Promise) in
      guard let target = SignInReturnTarget(port: port, path: path, state: state) else {
        promise.reject(SignInReturnListenException())
        return
      }
      self.server.start(target) { listening in
        if listening {
          promise.resolve()
        } else {
          promise.reject(SignInReturnListenException())
        }
      }
    }
    .runOnQueue(queue)

    AsyncFunction("stop") {
      self.server.stop()
    }
    .runOnQueue(queue)

    OnDestroy {
      self.queue.sync { self.server.stop() }
    }
  }
}
