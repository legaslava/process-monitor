// Transform service: код стану -> підпис
(function (i) {
  var m = {
    RUN: '▶ працює', STARVED: '⏸ очікує деталі', BLOCKED: '⏹ заблокована', DOWN: '⚠ аварія', MAINT: '🔧 обслуговування',
    IN_CONTROL: '✔ під контролем', OUT_OF_CONTROL: '✖ поза контролем'
  };
  return m[String(i).trim()] || String(i);
})(input)
