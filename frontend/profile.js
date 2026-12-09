export const SEGMENTS = [['北坡', 116, 238], ['山脊', 238, 351], ['东谷', 351, 127]];

export function renderProfile(container) {
  const list = document.createElement('ol');
  for (const [name, start, finish] of SEGMENTS) {
    const row = document.createElement('li');
    row.dataset.segment = name;
    row.textContent = `${name}：${start} 至 ${finish} 米`;
    list.append(row);
  }
  container.replaceChildren(list);
}
