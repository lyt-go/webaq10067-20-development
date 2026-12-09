import {
  mountConfirmationRecords,
  recordDeskClickEvidence,
  recordDeskFirstOpen,
} from './src/handoff/desk-observations';

const button = document.querySelector('#open');
const profile = document.querySelector('#profile');
const obsNote = document.querySelector('#obs-note');
const confirmBox = document.querySelector('#confirm-records');

// 真实首开证据：页面一打开就登记一轮观测（文档请求 + 首开事件 + 页面资源），
// 同时把同源工作台里的报告确认记录渲染到图册页。
const openRound = recordDeskFirstOpen({
  url: window.location.href,
  title: document.title,
});
mountConfirmationRecords(confirmBox);

function setObsNote(text) {
  if (obsNote) obsNote.textContent = text;
}

setObsNote(`已记录本轮真实首开观测 ${openRound.roundId}；点击「查看沿线剖面」将补全点击与资源证据。`);

button.addEventListener('click', async () => {
  // 保持点击时才动态加载 profile.js 的真实行为，点击本身对应一次脚本请求。
  const { renderProfile, SEGMENTS } = await import('./profile.js');
  renderProfile(profile);
  const round = recordDeskClickEvidence(openRound.roundId, {
    segments: SEGMENTS.map(([name, start, finish]) => ({ name, start, finish })),
    target: '#open',
  });
  setObsNote(
    `本轮证据已完整登记 ${round.roundId}：首开 + 点击，共 ${round.resources.length} 项已实际观察资源、${round.tags.length} 个标签、${round.requests.length} 条请求。可在工作台「观测交接」中选取本轮发布只读交接。`,
  );
  button.textContent = '重新查看沿线剖面';
});
