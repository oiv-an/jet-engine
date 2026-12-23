// Page language: the choice made on the Sponli home page, else the browser language.
// The rendered video is always Russian. Russian texts are the keys.
const rendering = new URLSearchParams(location.search).has("render");

function pick() {
  if (rendering) return "ru";
  try {
    const saved = localStorage.getItem("lang");
    if (saved === "ru" || saved === "en") return saved;
  } catch {}
  return (navigator.language || "en").toLowerCase().startsWith("ru") ? "ru" : "en";
}

export const lang = pick();
export const locale = lang === "ru" ? "ru-RU" : "en-US";

const EN = {
  "Реактивный двигатель из одной фразы": "A jet engine from one sentence",
  "Спроектируй": "Design",
  "реактивный двигатель": "a jet engine",
  "Расчёт": "Calculation",
  "Чертёж": "Blueprint",
  "Детали": "Parts",
  "Сборка": "Assembly",
  "Запуск": "Start",
  "Ролик": "Film",
  "Разобрать": "Take apart",
  "Разрез": "Cutaway",
  "Тяга": "Thrust",
  "Расход воздуха": "Airflow",
  "Двухконтурность": "Bypass ratio",
  "Степень сжатия": "Pressure ratio",
  "Газ перед турбиной": "Turbine inlet gas",
  "Вал вентилятора": "Fan shaft",
  "Вал компрессора": "Compressor shaft",
  "Ступеней": "Stages",
  "Вентилятор": "Fan",
  "Компрессор": "Compressor",
  "Камера сгорания": "Combustor",
  "Турбина": "Turbine",
  "Сопло": "Nozzle",
  "Длина": "Length",
  "Газ": "Gas",
  "кН": "kN",
  "кг/с": "kg/s",
  "об/мин": "rpm",
  "лопаток на месте": "blades in place",
  "Упрощённый термодинамический расчёт": "Simplified thermodynamic calculation",
  "Спроектировал\nи собрал ИИ": "Designed and\nbuilt by AI",
  "Демонстрация, расчёт упрощённый": "Demonstration, simplified calculation",
  "Telegram-канал": "Telegram",
  "все проекты": "all projects",
  "Браузер отключил 3D-графику на этой странице": "The browser turned off 3D graphics on this page",
  "Перезагрузить": "Reload",
};

export function tr(text) {
  if (lang === "ru") return text;
  return (
    EN[text] ??
    text
      .replace(/^(.+) лопаток, (\d+) ступеней, всё из кода$/, "$1 blades, $2 stages, all from code")
      .replace(/^ступеней: /, "stages: ")
      .replace(/(\d),(\d+) м$/, "$1.$2 m")
      .replace(/ м\/с$/, " m/s")
  );
}
