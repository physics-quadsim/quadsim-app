// Графики в реальном времени.
//
// ЗАГЛУШКА: ничего не рисует.
// TODO(визуализация): uPlot (уже в зависимостях) — положение, углы, скорости, тяги,
//   силы и моменты; окно ~20 с; перерисовка не чаще ~15 раз/с; очистка при сбросе (t уменьшилось).

export class Charts {
  constructor(container) {
    this.container = container;
    container.innerHTML = '<div class="charts-todo">TODO: графики</div>';
  }

  push(state) {}
}
