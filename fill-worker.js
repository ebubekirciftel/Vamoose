// "Rastgele doldur" Worker'ı (v0.3.2): ana iş parçacığı donmaz. gen(size, zorluk) -> gen.js (takılabilir üretici + puanlayıcı).
// Mesajlar: gelen { id, params:{w,h,difficulty,sp,seed,budgetMs} } · giden { id, progress } (ilerleme) ve { id, result } (son).
import { gen } from "./gen.js";

if (typeof self !== "undefined" && typeof window === "undefined" && typeof self.postMessage === "function") {
  self.onmessage = (e) => {
    const { id, params } = e.data || {};
    let result = null;
    try {
      result = gen({ ...params, onProgress: (m) => self.postMessage({ id, progress: m }) });
      if (result) delete result.order;
    } catch (err) { result = null; }
    self.postMessage({ id, result });
  };
}
