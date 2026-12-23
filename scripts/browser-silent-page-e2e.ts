import { runBrowserFixture } from "./browser-fixture";

await runBrowserFixture({ name: "silent-page", title: "silent page", cases: { exact: 7 } });
