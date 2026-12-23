Pod::Spec.new do |s|
  s.name           = 'OpenBotSignInReturn'
  s.version        = '1.0.0'
  s.summary        = 'Takes the loopback return of an OpenBot sign-in page'
  s.description    = 'Listens on 127.0.0.1 during a sign-in and sends the return of that sign-in page to the app.'
  s.license        = 'PolyForm-Noncommercial-1.0.0'
  s.author         = 'OpenBot'
  s.homepage       = 'https://openbot.run'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.source_files = "**/*.swift"
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }
end
