import { runBrowserFixture } from "./browser-fixture";

await runBrowserFixture({ name: "restore-stall", title: "restore stall", cases: { exact: 4 } });
