// Keeps a trip someone started before logging in, or picked with "Book again".
const KEY = 'twendego_plan';
export const savePlan = (plan) => sessionStorage.setItem(KEY, JSON.stringify(plan));
export const takePlan = () => {
  try { return JSON.parse(sessionStorage.getItem(KEY)) || {}; } catch { return {}; } finally { sessionStorage.removeItem(KEY); }
};
