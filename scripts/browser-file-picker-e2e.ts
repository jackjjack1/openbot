import { runBrowserFixture } from "./browser-fixture";

await runBrowserFixture({ name: "file-picker", title: "file picker", cases: { exact: 10 }, pagePreload: true });
