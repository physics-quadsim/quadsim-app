// Панель управления (lil-gui). Каждое изменение -> сообщение на сервер (PROTOCOL.md).
//
// ЗАГЛУШКА: только автопилот и сброс — как пример паттерна.
// TODO(визуализация): цель автопилота, ручные тяги 4 моторов, ветер/турбулентность/порыв,
//   груз, смещение ЦМ, отказы моторов, пауза.

import GUI from 'lil-gui';

export function createUI(socket, params) {
  const gui = new GUI({ title: 'Управление' });
  const c = { autopilot: true };

  gui.add(c, 'autopilot').name('Автостабилизация').onChange((on) => socket.send('autopilot', { on }));
  gui.add({ reset: () => socket.send('reset') }, 'reset').name('↺ Сброс');

  return gui;
}
