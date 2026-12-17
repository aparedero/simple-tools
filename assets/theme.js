// Runs in <head> so the theme is applied before first paint (no flash).
const THEME_KEY = "simple-tools:theme";
const preferred = matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
document.documentElement.dataset.theme = localStorage.getItem(THEME_KEY) || preferred;

addEventListener("DOMContentLoaded", () => {
  const button = document.getElementById("theme");
  const render = () => {
    const toLight = document.documentElement.dataset.theme === "dark";
    button.textContent = toLight ? "☀️" : "🌙";
    button.setAttribute("aria-label", toLight ? "Light theme" : "Dark theme");
  };
  button.addEventListener("click", () => {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    localStorage.setItem(THEME_KEY, next);
    render();
  });
  render();
});
