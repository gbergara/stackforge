// Register the locale files for tests that import the pure engine or i18n core directly.
import "./i18n/resources";
import "./testPlay"; // answers what the screens ask the rules
import { afterEach } from "vitest";

// Playing years of the game never pauses: without a break between tests, a long file on a busy machine leaves
// Vitest's worker unable to answer for a minute, and the run fails with every test passed.
afterEach(() => new Promise<void>((done) => setTimeout(done)));
