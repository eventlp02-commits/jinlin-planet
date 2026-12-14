// Cozy Village Quests (4 distinct multi-step / interactive errands) + Auto-Save + 3 Manual Slots + JSON Export/Import

export const QUESTS = [
  {
    id: 'q_paddy',
    title: '稻田大叔的嘱托',
    giver: '稻田大叔',
    desc: '先去西边水车广场查看老水车运转，再回北田向稻田大叔报个平安。',
    target: { name: '水车广场', x: -70.5, z: 16.5 },
    returnTarget: { name: '稻田大叔 (北田)', x: 22.0, z: -79.0 },
    doneNote: '老水车运转顺畅，稻田大叔寄来一张水乡明信片表谢意！',
  },
  {
    id: 'q_tea',
    title: '榕荫品单丛茶',
    giver: '谈公祠前坪',
    desc: '来到谈公祠前坪茶座，对着街坊按 E 听听故事或按 1~4 撒个娇讨杯热茶。',
    target: { name: '谈公祠前坪茶座', x: 2.0, z: 17.8 },
    doneNote: '公祠榕荫下茗香四溢，阿婆与福伯夸你家毛孩子懂礼貌！',
  },
  {
    id: 'q_ball',
    title: '村场踢球热身',
    giver: '金林篮球场',
    desc: '去村中篮球场用小爪子踢起篮球，开心玩耍一回。',
    target: { name: '金林篮球场', x: -23.6, z: 16.0 },
    doneNote: '篮球在阳光下欢快弹跳，活力满满！',
  },
  {
    id: 'q_island',
    title: '北秀湖心岛漫游',
    giver: '北秀湖心',
    desc: '走过北秀湖三孔石桥，踏上青翠湖心小岛看白鹭齐飞、锦鲤戏水。',
    target: { name: '北秀湖心岛', x: -36.5, z: -60.0 },
    doneNote: '清风拂过北秀湖心，白鹭与锦鲤相映成画。',
  },
];

const SAVE_PREFIX = 'jinlin_v6_slot_';
const QUEST_KEY = 'jinlin_v6_quests';

export function createSaveAndQuestManager({ onQuestComplete, onQuestProgress, onStorageError } = {}) {
  let completedQuests = new Set();
  let paddyChecked = false;
  let lastError = null;
  try {
    const saved = JSON.parse(localStorage.getItem(QUEST_KEY) || '[]');
    if (Array.isArray(saved)) completedQuests = new Set(saved);
  } catch (err) {
    lastError = err;
  }

  function persistQuests() {
    try {
      localStorage.setItem(QUEST_KEY, JSON.stringify([...completedQuests]));
      lastError = null;
      return true;
    } catch (err) {
      lastError = err;
      onStorageError?.(err, '保存委托进度');
      return false;
    }
  }

  function completeQuest(id) {
    if (completedQuests.has(id)) return false;
    const q = QUESTS.find((item) => item.id === id);
    if (!q) return false;
    completedQuests.add(id);
    persistQuests();
    onQuestComplete?.(q, completedQuests.size, QUESTS.length);
    return true;
  }

  function updateQuests(walkState, unclePos = null) {
    if (!walkState?.walk) return;
    // q_paddy: two-stage errand (1. check waterwheels -> 2. return to Uncle)
    if (!completedQuests.has('q_paddy')) {
      const qp = QUESTS[0];
      if (!paddyChecked) {
        if (Math.hypot(walkState.x - qp.target.x, walkState.z - qp.target.z) < 4.5) {
          paddyChecked = true;
          const ret = unclePos || qp.returnTarget;
          onQuestProgress?.(qp, `已巡查水车运转，快回北田找「稻田大叔」汇报吧！`, ret);
        }
      } else {
        const ret = unclePos || qp.returnTarget;
        if (Math.hypot(walkState.x - ret.x, walkState.z - ret.z) < 5.0) {
          completeQuest('q_paddy');
        }
      }
    }
    if (!completedQuests.has('q_island')) {
      const qi = QUESTS[3];
      if (Math.hypot(walkState.x - qi.target.x, walkState.z - qi.target.z) < 4.6) {
        completeQuest('q_island');
      }
    }
    if (!completedQuests.has('q_tea')) {
      const qt = QUESTS[1];
      if (Math.hypot(walkState.x - qt.target.x, walkState.z - qt.target.z) < 3.6 && walkState.petAction) {
        completeQuest('q_tea');
      }
    }
  }

  function activeTargetFor(q, unclePos = null) {
    if (q.id === 'q_paddy' && paddyChecked) {
      return unclePos ? { name: '稻田大叔', x: unclePos.x, z: unclePos.z } : q.returnTarget;
    }
    return q.target;
  }

  function saveSlot(slotKey, snapshot) {
    const payload = {
      version: 6,
      savedAt: new Date().toLocaleString('zh-CN', { hour12: false }),
      ...snapshot,
      quests: [...completedQuests],
    };
    try {
      localStorage.setItem(SAVE_PREFIX + slotKey, JSON.stringify(payload));
      lastError = null;
      return payload;
    } catch (err) {
      lastError = err;
      onStorageError?.(err, '写入存档');
      return null;
    }
  }

  function readSlot(slotKey) {
    try {
      const raw = localStorage.getItem(SAVE_PREFIX + slotKey);
      return raw ? JSON.parse(raw) : null;
    } catch (err) {
      lastError = err;
      return null;
    }
  }

  function deleteSlot(slotKey) {
    try {
      localStorage.removeItem(SAVE_PREFIX + slotKey);
    } catch {}
  }

  function restoreQuests(list) {
    if (!Array.isArray(list)) return;
    completedQuests = new Set(list.filter((id) => QUESTS.some((q) => q.id === id)));
    persistQuests();
  }

  return {
    quests: QUESTS,
    completeQuest,
    updateQuests,
    activeTargetFor,
    get paddyChecked() { return paddyChecked; },
    get lastError() { return lastError; },
    hasQuest: (id) => completedQuests.has(id),
    get questCount() {
      return completedQuests.size;
    },
    get questTotal() {
      return QUESTS.length;
    },
    saveSlot,
    readSlot,
    deleteSlot,
    restoreQuests,
  };
}
