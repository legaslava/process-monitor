// Transform service: клас OEE -> підпис (World class >= 85 %, добре >= 70 %, задовільно >= 55 %)
(function (i) {
  var m = { WORLD: 'світовий рівень (≥ 85 %)', GOOD: 'добре (70–85 %)', FAIR: 'задовільно (55–70 %)', LOW: 'низький (< 55 %)' };
  return m[String(i).trim()] || String(i);
})(input)
