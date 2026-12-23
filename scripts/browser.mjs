// Starts Vite and the installed Chrome, returns a page showing the film.
import puppeteer from "puppeteer-core";
import { createServer } from "vite";

const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

export async function openFilm({ width = 1080, height = 1920, query = "?render" } = {}) {
  const server = await createServer({
    server: { host: "127.0.0.1", port: 0, hmr: false, watch: null },
    logLevel: "error",
  });
  await server.listen();
  const { port } = server.httpServer.address();
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: true,
    args: ["--use-angle=metal", "--enable-gpu", "--hide-scrollbars", "--mute-audio"],
    defaultViewport: { width, height, deviceScaleFactor: 1 },
  });
  const page = await browser.newPage();
  page.on("pageerror", (e) => console.error("PAGE ERROR", e.message));
  page.on("console", (m) => {
    if (["error", "warn"].includes(m.type())) console.error("CONSOLE", m.text().slice(0, 1500));
  });
  await page.goto(`http://127.0.0.1:${port}/${query}`);
  await page.waitForFunction("window.filmReady === true", { timeout: 60000 });
  return {
    page,
    async close() {
      await browser.close();
      await server.close();
    },
  };
}
