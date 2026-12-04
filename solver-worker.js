// Tarayıcı Worker'ı: ana iş parçacığı asla çözücüyü doğrudan çalıştırmaz.
// Kullanım: verifyInWorker(level) -> Promise<{status, ...}>
import { solve, LIMITS } from "./solver.js";
import { rate } from "./calibrate.js";

if (typeof self !== "undefined" && typeof window === "undefined" && typeof self.postMessage === "function") {
  self.onmessage = (e) => {
    const { id, level } = e.data || {};
    const r = solve(level, LIMITS);
    if (r.status === "solvable") r.difficulty = rate(level);
    self.postMessage({ id, result: r });
  };
}
