# Changelog

## [1.3.0](https://github.com/qwertyuiop8899/tvvoo/compare/v1.2.0...v1.3.0) (2026-12-13)


### Features

* **donations:** add ToastFlix-style PayPal donation banner, page & stream link; remove ElfHosted ([c86d430](https://github.com/qwertyuiop8899/tvvoo/commit/c86d4308e433cb1b06b299ddb27ef8f3b93f055b))
* **stream:** add direct play3 fallback from vavoo live2 index ([f5188e7](https://github.com/qwertyuiop8899/tvvoo/commit/f5188e741bc87423a0fcb9a90cf4bcdfc1cd382b))
* **stream:** add mirror fallback to mediahubmx-resolve.json ([39a4cdf](https://github.com/qwertyuiop8899/tvvoo/commit/39a4cdfb77ccc053e1655fc552830934df2f22d6))
* **stream:** unsigned v2 resolve stream + live2 index mirror domains ([b429186](https://github.com/qwertyuiop8899/tvvoo/commit/b4291861be61969c8fecdccb35e2de2d72547e71))


### Bug Fixes

* **catalog:** rebuild channel list from live2 index when vavoo catalog is down ([abc5c8b](https://github.com/qwertyuiop8899/tvvoo/commit/abc5c8bfdd7903189cfbc623ed4c87b42a8aab3e))
* **stream:** cap v2 resolve time so it never delays NoFreeze/Clean ([ee5a31b](https://github.com/qwertyuiop8899/tvvoo/commit/ee5a31b5c64ef68b3c9119b980898621568c572c))

## [1.2.0](https://github.com/qwertyuiop8899/tvvoo/compare/v1.1.25...v1.2.0) (2026-10-22)


### Features

* **catalog:** bundle Italy M3U instead of fetching it from piholo/logo ([76a3f57](https://github.com/qwertyuiop8899/tvvoo/commit/76a3f5759b354d446f690f0eba7cfc4f50468de5))

## [1.1.25](https://github.com/qwertyuiop8899/tvvoo/compare/v1.1.24...v1.1.25) (2026-10-22)


### Bug Fixes

* **catalog:** Italy genres empty after a failed M3U fetch ([ff27526](https://github.com/qwertyuiop8899/tvvoo/commit/ff27526919f8ad5c83aee051b38786df3ef1abc2))

## [1.1.24](https://github.com/qwertyuiop8899/tvvoo/compare/v1.1.23...v1.1.24) (2026-10-20)


### Bug Fixes

* **epg:** declare date extra only for Italy, dedupe programmes ([3ce47da](https://github.com/qwertyuiop8899/tvvoo/commit/3ce47dafb5226c4b6b36cea778d2e752b5f0a14e))

## [1.1.23](https://github.com/qwertyuiop8899/tvvoo/compare/v1.1.22...v1.1.23) (2026-10-07)


### Bug Fixes

* add pagination retries with 2s backoff and safeguard against truncated catalog caching ([0dc224b](https://github.com/qwertyuiop8899/tvvoo/commit/0dc224bc7ed76a699c82c0275ba130b4829175ba))

## [1.1.22](https://github.com/qwertyuiop8899/tvvoo/compare/v1.1.21...v1.1.22) (2026-10-02)


### Bug Fixes

* optimize No-Freeze manifest proxy with non-blocking background token renewal and HTTP keep-alive ([5790dcc](https://github.com/qwertyuiop8899/tvvoo/commit/5790dcc7b11b528095e79038a65a58ff2fe31287))

## [1.1.21](https://github.com/qwertyuiop8899/tvvoo/compare/v1.1.20...v1.1.21) (2026-09-29)


### Bug Fixes

* prevent empty catalog caching and auto-recover on-demand channel lists ([788bbe2](https://github.com/qwertyuiop8899/tvvoo/commit/788bbe2e3b704652b829aeb9d95dc101267a90a3))

## [1.1.20](https://github.com/qwertyuiop8899/tvvoo/compare/v1.1.19...v1.1.20) (2026-09-28)


### Bug Fixes

* update landing page with modern responsive 3D globe interface ([bfd3cc6](https://github.com/qwertyuiop8899/tvvoo/commit/bfd3cc67b70a7aef41dfe5358909ca5b5a5ded54))

## [1.1.19](https://github.com/qwertyuiop8899/tvvoo/compare/v1.1.18...v1.1.19) (2026-09-24)


### Bug Fixes

* add live manifest endpoint with automatic background token renewal ([5bb4037](https://github.com/qwertyuiop8899/tvvoo/commit/5bb4037c507905038ad837ef291f46eaccfb6705))

## [1.1.18](https://github.com/qwertyuiop8899/tvvoo/compare/v1.1.17...v1.1.18) (2026-09-23)


### Bug Fixes

* Refactor posterShape and remove unused behaviorHints ([1ddcc52](https://github.com/qwertyuiop8899/tvvoo/commit/1ddcc52364563c7157646af0b9f68d9f1653054b))

## [1.1.17](https://github.com/qwertyuiop8899/tvvoo/compare/v1.1.16...v1.1.17) (2026-09-23)


### Bug Fixes

* formatting of channel property comment ([a10e46a](https://github.com/qwertyuiop8899/tvvoo/commit/a10e46a10d703baed93264a906da95aa68f32e43))

## [1.1.16](https://github.com/qwertyuiop8899/tvvoo/compare/v1.1.15...v1.1.16) (2026-09-09)


### Bug Fixes

* addon.ts ([4726d2e](https://github.com/qwertyuiop8899/tvvoo/commit/4726d2e7259b5a5b39777d68b77fd7fbaa14a821))
* landing.html ([68868cf](https://github.com/qwertyuiop8899/tvvoo/commit/68868cfc28529897b2ea2572f50bd2280105ac6a))

## [1.1.15](https://github.com/qwertyuiop8899/tvvoo/compare/v1.1.14...v1.1.15) (2026-08-01)


### Bug Fixes

* addon.ts ([83bfe45](https://github.com/qwertyuiop8899/tvvoo/commit/83bfe452c26e289c929af0ea6cfd4d8df1d64390))
* addon.ts ([25ee03f](https://github.com/qwertyuiop8899/tvvoo/commit/25ee03f9f7445825c0b20beabf75136f0c455167))

## [1.1.14](https://github.com/qwertyuiop8899/tvvoo/compare/v1.1.13...v1.1.14) (2026-07-27)


### Bug Fixes

* addon.ts ([b0c1491](https://github.com/qwertyuiop8899/tvvoo/commit/b0c1491446259a944dd8ed1deebd72e3d860840e))

## [1.1.13](https://github.com/qwertyuiop8899/tvvoo/compare/v1.1.12...v1.1.13) (2026-07-27)


### Bug Fixes

* addon.ts ([5563a4a](https://github.com/qwertyuiop8899/tvvoo/commit/5563a4a30e9f971ea83f11450365cba24010f17b))

## [1.1.12](https://github.com/qwertyuiop8899/tvvoo/compare/v1.1.11...v1.1.12) (2026-07-27)


### Bug Fixes

* donation addon.ts ([1d827ee](https://github.com/qwertyuiop8899/tvvoo/commit/1d827ee5c3a0e8727bb8d369bff58ed01bc752a5))
* donation package.json ([1fa0399](https://github.com/qwertyuiop8899/tvvoo/commit/1fa039983e32f0a3e42b1902ba14e1d2a4d177a4))
* landing.html ([8c70849](https://github.com/qwertyuiop8899/tvvoo/commit/8c708494889c5f1f544d61c75431f0b4ba9b3d9d))

## [1.1.11](https://github.com/qwertyuiop8899/tvvoo/compare/v1.1.10...v1.1.11) (2026-06-14)


### Bug Fixes

* addon.ts ([e3350cf](https://github.com/qwertyuiop8899/tvvoo/commit/e3350cf88d02b98971e200b4df765354a7c03e98))

## [1.1.10](https://github.com/qwertyuiop8899/tvvoo/compare/v1.1.9...v1.1.10) (2026-05-31)


### Bug Fixes

* addon.ts ([74297f6](https://github.com/qwertyuiop8899/tvvoo/commit/74297f6c5c435e4a14e5eb585a409dc9fe5a7448))

## [1.1.9](https://github.com/qwertyuiop8899/tvvoo/compare/v1.1.8...v1.1.9) (2026-04-30)


### Bug Fixes

* mfp ep ([2e85cec](https://github.com/qwertyuiop8899/tvvoo/commit/2e85cec55f7dfd75a8685a1c16a8660eec3fab80))
* mfp ep ([15c63d4](https://github.com/qwertyuiop8899/tvvoo/commit/15c63d42b072fbd6ccc4644992927ad2edb60f49))
* mfp ep ([43e0763](https://github.com/qwertyuiop8899/tvvoo/commit/43e07632041bc0425c275dd2b2f634d9a6b06565))
* mfp ep ([22cb80b](https://github.com/qwertyuiop8899/tvvoo/commit/22cb80b415b32ccbc6af083e23cdb93b38634ebe))

## [1.1.8](https://github.com/qwertyuiop8899/tvvoo/compare/v1.1.7...v1.1.8) (2026-03-26)


### Bug Fixes

* version ([723f1d3](https://github.com/qwertyuiop8899/tvvoo/commit/723f1d329f8751a0ec4591b593407d38ee40f023))

## [1.1.7](https://github.com/qwertyuiop8899/tvvoo/compare/v1.1.6...v1.1.7) (2026-03-25)


### Bug Fixes

* addon.ts ([f541138](https://github.com/qwertyuiop8899/tvvoo/commit/f541138f75a85cb2b09a90157b2f044487624d50))
* home catalog ([b9e9df3](https://github.com/qwertyuiop8899/tvvoo/commit/b9e9df30ac5d9bb5d0c72379c04fe16e29754823))

## [1.1.6](https://github.com/qwertyuiop8899/tvvoo/compare/v1.1.5...v1.1.6) (2026-03-25)


### Bug Fixes

* version and cache ([7fb92db](https://github.com/qwertyuiop8899/tvvoo/commit/7fb92db38fa53e9635981f2ae84f06a46f9a1108))

## [1.1.5](https://github.com/qwertyuiop8899/tvvoo/compare/v1.1.4...v1.1.5) (2026-03-25)


### Bug Fixes

* addon.ts ([eeff353](https://github.com/qwertyuiop8899/tvvoo/commit/eeff353ce06f8cbe56ac0cdb139716d8f23fcd78))

## [1.1.4](https://github.com/qwertyuiop8899/tvvoo/compare/v1.1.3...v1.1.4) (2026-03-23)


### Bug Fixes

* fr channler ([da87f34](https://github.com/qwertyuiop8899/tvvoo/commit/da87f34a676c1dad7d5b705e03cc9eb7578d0d64))

## [1.1.3](https://github.com/qwertyuiop8899/tvvoo/compare/v1.1.2...v1.1.3) (2026-03-23)


### Bug Fixes

* rollback... ([285b558](https://github.com/qwertyuiop8899/tvvoo/commit/285b5588bfe42966aec14b593418377b2b362799))

## [1.1.2](https://github.com/qwertyuiop8899/tvvoo/compare/v1.1.1...v1.1.2) (2026-03-23)


### Bug Fixes

* french cat ([e564a99](https://github.com/qwertyuiop8899/tvvoo/commit/e564a99f6063ed6ce2a9abbf6ba28043a6d63f2c))

## [1.1.1](https://github.com/qwertyuiop8899/tvvoo/compare/v1.1.0...v1.1.1) (2026-03-17)


### Bug Fixes

* mfp-ep ([7132163](https://github.com/qwertyuiop8899/tvvoo/commit/7132163090cc942cbc8ed6fd0f58df55e351a7d5))

## [1.1.0](https://github.com/qwertyuiop8899/tvvoo/compare/v1.0.22...v1.1.0) (2026-03-16)


### Features

* introduce release versions ([126f721](https://github.com/qwertyuiop8899/tvvoo/commit/126f721e420e2753e121ea60f8ee5bb8034d382e))
* introduce release versions ([a237e9a](https://github.com/qwertyuiop8899/tvvoo/commit/a237e9a4e12cee79188b31a45062bacf72cd45ff))


### Bug Fixes

* 3 mode ([e741796](https://github.com/qwertyuiop8899/tvvoo/commit/e7417963f2096d920cd0744fb1e3690e62644777))
* add logo ([408a6da](https://github.com/qwertyuiop8899/tvvoo/commit/408a6dae2705d6f71ea403f164cb872071d2cd99))
* add logo ([d36f618](https://github.com/qwertyuiop8899/tvvoo/commit/d36f6186d2961f4db24217693ee121214ac5da4c))
* addon fallback ([fec3df7](https://github.com/qwertyuiop8899/tvvoo/commit/fec3df742e7a9edbb3074b9761dfcebbabf32b96))
* Bump version from 2.0.23 to 3.0.23 ([0d72294](https://github.com/qwertyuiop8899/tvvoo/commit/0d722942f5507c4e673251a76cf463b6031048e0))
* category ([7cd02d1](https://github.com/qwertyuiop8899/tvvoo/commit/7cd02d117e5810d6345d2dd093bd9472cb3eff72))
* cors ([b9b29fb](https://github.com/qwertyuiop8899/tvvoo/commit/b9b29fbc98f7a99600f0328f3ec518d94192f5ec))
* cors e log ([5cb3c1d](https://github.com/qwertyuiop8899/tvvoo/commit/5cb3c1dfdd306255823d2da295f8383893c99020))
* direct vpn ([8096552](https://github.com/qwertyuiop8899/tvvoo/commit/809655297f15a18c9f33f4b2079a923591e66589))
* fix ([910979a](https://github.com/qwertyuiop8899/tvvoo/commit/910979ab8b6327120d783e526c85d904259f36f8))
* fix proxy ([f8f4975](https://github.com/qwertyuiop8899/tvvoo/commit/f8f4975e9312f38c8dab3b5cb0ad92fdf80fec92))
* force update ([c678286](https://github.com/qwertyuiop8899/tvvoo/commit/c6782867159e0ba06abfb444d2fcbe383f19b2af))
* group channel (1) and (2) and fix none cat ([dd2f711](https://github.com/qwertyuiop8899/tvvoo/commit/dd2f71178b206180a329621f872981108b89d90d))
* group channel (1) and (2) and fix none cat ([dd2f711](https://github.com/qwertyuiop8899/tvvoo/commit/dd2f71178b206180a329621f872981108b89d90d))
* landing ([f07cc06](https://github.com/qwertyuiop8899/tvvoo/commit/f07cc0630b27a566b01fee778803125f190bf02d))
* lists.json usage ([1a3a5fa](https://github.com/qwertyuiop8899/tvvoo/commit/1a3a5fac2d57c880950b7c22aceb611dac28a0c9))
* logo ([02c0db6](https://github.com/qwertyuiop8899/tvvoo/commit/02c0db617e557037356a6d5ef89d47b636e36ebe))
* Logo ([ae698c6](https://github.com/qwertyuiop8899/tvvoo/commit/ae698c69cd4ac4ad23a9e50bf4b33f6d8945f710))
* remove direct ([01a9d55](https://github.com/qwertyuiop8899/tvvoo/commit/01a9d55c055b7356124f501f32ea303389cf092d))
* search ([bf7d81e](https://github.com/qwertyuiop8899/tvvoo/commit/bf7d81e70b4d205d4f3d8389c9c29021e8ee63c2))
* search ([7eca03a](https://github.com/qwertyuiop8899/tvvoo/commit/7eca03a1755bcb411a53f47148b6978f07fd4dfa))
* search ([1ff97c0](https://github.com/qwertyuiop8899/tvvoo/commit/1ff97c0eb7f2b0346c469d570ae7eba16c7a216b))
* search ([85c8670](https://github.com/qwertyuiop8899/tvvoo/commit/85c86708ddd71e80203dc0cb44a9738aa886ffae))
* Search ([85c8670](https://github.com/qwertyuiop8899/tvvoo/commit/85c86708ddd71e80203dc0cb44a9738aa886ffae))
* spain logo and cat ([65f33ba](https://github.com/qwertyuiop8899/tvvoo/commit/65f33ba20892fe34a0bd766cc9aa98f169bb81ec))
* updating name ([4e0f42b](https://github.com/qwertyuiop8899/tvvoo/commit/4e0f42bb644a25310bc2336a687ac3010ec2d1f6))
* version ([3779d61](https://github.com/qwertyuiop8899/tvvoo/commit/3779d611c2ca158517e8018e4f32d1f1bbdec4bb))
* version ([8b6cd7b](https://github.com/qwertyuiop8899/tvvoo/commit/8b6cd7b5104ae95b15483ebb8d0ab61dbb3651d2))
* version ([30b140f](https://github.com/qwertyuiop8899/tvvoo/commit/30b140f0dd12ed37fe02da3ae264694f1ab887e5))
* version ([07f3e3c](https://github.com/qwertyuiop8899/tvvoo/commit/07f3e3cb659e8d1687105a3e7ec47ce17a0ca3e6))
* version plg ([502e903](https://github.com/qwertyuiop8899/tvvoo/commit/502e903e2c775b1832715156e87951b225018473))
* versionpl ([0dc54db](https://github.com/qwertyuiop8899/tvvoo/commit/0dc54db8e1e9e9c986de7558d71e49ce8d03e528))
* vvvooo ([42e2d9a](https://github.com/qwertyuiop8899/tvvoo/commit/42e2d9a6dd4150fadc831e0b0dfeef10e3a0064f))
* worker ([01fbefc](https://github.com/qwertyuiop8899/tvvoo/commit/01fbefc4f8fe6b193806bbe053d8c815667796a8))

## [1.0.22](https://github.com/qwertyuiop8899/tvvoo/compare/v1.0.21...v1.0.22) (2026-03-15)


### Bug Fixes

* addon fallback ([fec3df7](https://github.com/qwertyuiop8899/tvvoo/commit/fec3df742e7a9edbb3074b9761dfcebbabf32b96))

## [1.0.21](https://github.com/qwertyuiop8899/tvvoo/compare/v1.0.20...v1.0.21) (2026-03-15)


### Bug Fixes

* direct vpn ([8096552](https://github.com/qwertyuiop8899/tvvoo/commit/809655297f15a18c9f33f4b2079a923591e66589))
* landing ([f07cc06](https://github.com/qwertyuiop8899/tvvoo/commit/f07cc0630b27a566b01fee778803125f190bf02d))
* vvvooo ([42e2d9a](https://github.com/qwertyuiop8899/tvvoo/commit/42e2d9a6dd4150fadc831e0b0dfeef10e3a0064f))

## [1.0.20](https://github.com/qwertyuiop8899/tvvoo/compare/v1.0.19...v1.0.20) (2026-02-25)


### Bug Fixes

* version ([3779d61](https://github.com/qwertyuiop8899/tvvoo/commit/3779d611c2ca158517e8018e4f32d1f1bbdec4bb))

## [1.0.19](https://github.com/qwertyuiop8899/tvvoo/compare/v1.0.18...v1.0.19) (2026-02-25)


### Bug Fixes

* Bump version from 2.0.23 to 3.0.23 ([0d72294](https://github.com/qwertyuiop8899/tvvoo/commit/0d722942f5507c4e673251a76cf463b6031048e0))

## [1.0.18](https://github.com/qwertyuiop8899/tvvoo/compare/v1.0.17...v1.0.18) (2026-02-13)


### Bug Fixes

* version ([8b6cd7b](https://github.com/qwertyuiop8899/tvvoo/commit/8b6cd7b5104ae95b15483ebb8d0ab61dbb3651d2))
* version ([30b140f](https://github.com/qwertyuiop8899/tvvoo/commit/30b140f0dd12ed37fe02da3ae264694f1ab887e5))

## [1.0.17](https://github.com/qwertyuiop8899/tvvoo/compare/v1.0.16...v1.0.17) (2026-02-13)


### Bug Fixes

* 3 mode ([e741796](https://github.com/qwertyuiop8899/tvvoo/commit/e7417963f2096d920cd0744fb1e3690e62644777))

## [1.0.16](https://github.com/qwertyuiop8899/tvvoo/compare/v1.0.15...v1.0.16) (2026-02-13)


### Bug Fixes

* search ([bf7d81e](https://github.com/qwertyuiop8899/tvvoo/commit/bf7d81e70b4d205d4f3d8389c9c29021e8ee63c2))
* version ([07f3e3c](https://github.com/qwertyuiop8899/tvvoo/commit/07f3e3cb659e8d1687105a3e7ec47ce17a0ca3e6))
* version plg ([502e903](https://github.com/qwertyuiop8899/tvvoo/commit/502e903e2c775b1832715156e87951b225018473))
* versionpl ([0dc54db](https://github.com/qwertyuiop8899/tvvoo/commit/0dc54db8e1e9e9c986de7558d71e49ce8d03e528))

## [1.0.15](https://github.com/qwertyuiop8899/tvvoo/compare/v1.0.14...v1.0.15) (2026-02-12)


### Bug Fixes

* search ([7eca03a](https://github.com/qwertyuiop8899/tvvoo/commit/7eca03a1755bcb411a53f47148b6978f07fd4dfa))

## [1.0.14](https://github.com/qwertyuiop8899/tvvoo/compare/v1.0.13...v1.0.14) (2026-02-09)


### Bug Fixes

* fix ([2958297](https://github.com/qwertyuiop8899/tvvoo/commit/29582979d855f5f15640853f6b78e0bff466cd7f))

## [1.0.13](https://github.com/qwertyuiop8899/tvvoo/compare/v1.0.12...v1.0.13) (2026-01-26)


### Bug Fixes

* category ([393ec63](https://github.com/qwertyuiop8899/tvvoo/commit/393ec63645481368ef73a4835774da283280ab6d))

## [1.0.12](https://github.com/qwertyuiop8899/tvvoo/compare/v1.0.11...v1.0.12) (2026-01-25)


### Bug Fixes

* worker ([d1c3ff4](https://github.com/qwertyuiop8899/tvvoo/commit/d1c3ff4fb42d6c3549229c8cf9c0ae5accdf947b))

## [1.0.11](https://github.com/qwertyuiop8899/tvvoo/compare/v1.0.10...v1.0.11) (2026-01-25)


### Bug Fixes

* fix proxy ([2caaa91](https://github.com/qwertyuiop8899/tvvoo/commit/2caaa91164d680d37f464bffb420a1720818a587))

## [1.0.10](https://github.com/qwertyuiop8899/tvvoo/compare/v1.0.9...v1.0.10) (2026-01-21)


### Bug Fixes

* force update ([49f7347](https://github.com/qwertyuiop8899/tvvoo/commit/49f7347155b20faade5dc241e86d74a008a49069))

## [1.0.9](https://github.com/qwertyuiop8899/tvvoo/compare/v1.0.8...v1.0.9) (2026-01-11)


### Bug Fixes

* cors ([19adead](https://github.com/qwertyuiop8899/tvvoo/commit/19adead736eed8afb86866070fc1472fbf69bef2))

## [1.0.8](https://github.com/qwertyuiop8899/tvvoo/compare/v1.0.7...v1.0.8) (2026-01-10)


### Bug Fixes

* cors e log ([899b8f3](https://github.com/qwertyuiop8899/tvvoo/commit/899b8f39235f17c43b48600b6842941b34142bdf))

## [1.0.7](https://github.com/qwertyuiop8899/tvvoo/compare/v1.0.6...v1.0.7) (2025-12-24)


### Bug Fixes

* logo ([752aba3](https://github.com/qwertyuiop8899/tvvoo/commit/752aba31e8646f88e3a66e55e8bd77ca3d834630))

## [1.0.6](https://github.com/qwertyuiop8899/tvvoo/compare/v1.0.5...v1.0.6) (2025-09-16)


### Bug Fixes

* add logo ([648d403](https://github.com/qwertyuiop8899/tvvoo/commit/648d403d42c2596fadb3d62ff9ccc522a75c544b))
* add logo ([5d45c67](https://github.com/qwertyuiop8899/tvvoo/commit/5d45c67fa861f41221a228e5c296d4b13531e8bf))

## [1.0.5](https://github.com/qwertyuiop8899/tvvoo/compare/v1.0.4...v1.0.5) (2025-09-16)


### Bug Fixes

* lists.json usage ([59c6e82](https://github.com/qwertyuiop8899/tvvoo/commit/59c6e82eeb84aeb3ac37799c0b027d238eac3163))
* Logo ([4dc1205](https://github.com/qwertyuiop8899/tvvoo/commit/4dc1205ae9a0a0bf98e582feb349ae3f13f615d4))

## [1.0.4](https://github.com/qwertyuiop8899/tvvoo/compare/v1.0.3...v1.0.4) (2025-09-13)


### Bug Fixes

* spain logo and cat ([196744c](https://github.com/qwertyuiop8899/tvvoo/commit/196744c24dbaa04c8510215e58618f91308be8b6))

## [1.0.3](https://github.com/qwertyuiop8899/tvvoo/compare/v1.0.2...v1.0.3) (2025-09-01)


### Bug Fixes

* group channel (1) and (2) and fix none cat ([b703027](https://github.com/qwertyuiop8899/tvvoo/commit/b7030275e86579eeb07b4a5542dc324d36eaf93b))
* group channel (1) and (2) and fix none cat ([b703027](https://github.com/qwertyuiop8899/tvvoo/commit/b7030275e86579eeb07b4a5542dc324d36eaf93b))

## [1.0.2](https://github.com/qwertyuiop8899/tvvoo/compare/v1.0.1...v1.0.2) (2025-08-30)


### Bug Fixes

* search ([e37beb8](https://github.com/qwertyuiop8899/tvvoo/commit/e37beb8636df891df5790d1484aa6781e9c0f220))
* Search ([e37beb8](https://github.com/qwertyuiop8899/tvvoo/commit/e37beb8636df891df5790d1484aa6781e9c0f220))

## [1.0.1](https://github.com/qwertyuiop8899/tvvoo/compare/v1.0.0...v1.0.1) (2025-08-29)


### Bug Fixes

* updating name ([abedbe1](https://github.com/qwertyuiop8899/tvvoo/commit/abedbe19b50a425115cdccf2ba382b0bdc6e0b2e))

## 1.0.0 (2025-08-29)


### Features

* introduce release versions ([fecda1c](https://github.com/qwertyuiop8899/tvvoo/commit/fecda1c5fed1e1d7ffa07d8a2cf30b842becf166))
* introduce release versions ([712ace8](https://github.com/qwertyuiop8899/tvvoo/commit/712ace8e860488712fac982ec3a2bc04838d4c37))
