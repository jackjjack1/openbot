import { runBrowserFixture } from "./browser-fixture";

await runBrowserFixture({ name: "hidden-dialog", title: "hidden dialog", cases: { exact: 10 } });
