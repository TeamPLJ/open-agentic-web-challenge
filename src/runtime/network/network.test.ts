// `npm test` runs src/**/*.test.ts only. The R02 tests are plain ESM, so load them from here.
import "./test/judge.test.mjs";
import "./test/entry.test.mjs";
import "./test/from-public-list.test.mjs";
import "./test/schema.test.mjs";
import "./test/platform.test.mjs";
import "./test/site.test.mjs";
import "./test/purity.test.mjs";
import "./test/peers.test.mjs";
import "./test/connection.test.mjs";
