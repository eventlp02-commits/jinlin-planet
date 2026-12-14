import { propPlacement } from './npc-fitting.js';

// Landmark characters and their freestanding props, shared by rendering, planting and clearance checks.
export const ALL_NPC_SPECS = [
  // --- 村口镬耳门楼迎宾广场 (Village Entrance Gate -88, 90) ---
  { x: -93.2, z: 99.5, yaw: 2.35, scale: 0.92, elevOff: 0.00, file: 'abeto_npc_boss.glb', targetH: 1.68, female: false, voiceProfile: 'uncle', acc: 'palm_fan', name: '谈村长', role: '镬耳门楼迎宾村长', prop: 'lectern', lines: ['欢迎来到广东德庆金林水乡！我手上这份是全村游览导图。', '带着你的柴犬四处逛逛吧，全村十九位街坊和小动物都在等你！'] },
  { x: -78.5, z: 101.0, yaw: -2.20, patrol: 0.35, scale: 0.96, elevOff: 0.00, file: 'abeto_npc_scout.glb', targetH: 1.58, female: false, voiceProfile: 'youth', name: '徒步阿强', role: '背囊旅行探险家', prop: 'signpost', lines: ['我背着大行囊专门来金林水乡写生徒步，这里的古村落保存得太漂亮了！', '顺着石板路一直往前走，可以打卡全村八大地标哦！'] },

  // --- 村展馆前坪 (Village Exhibition Hall -31.8, 49.5): Warm Linen Archivist Vest + Coat! ---
  { x: -33.6, z: 49.6, yaw: 0.15, scale: 0.91, elevOff: 0.02, file: 'abeto_npc_female-scientist.glb', targetH: 1.68, female: true, voiceProfile: 'girl', name: '桂兰博士', role: '古建文保女学者', prop: 'easel', lines: ['我们团队正在村展馆整理金林古建测绘档案，每一扇满洲窗都有故事。', '走过石拱桥时记得留意桥头的石灯柱和雕花莲花头呀！'] },
  { x: -28.8, z: 49.5, yaw: -0.15, scale: 0.92, elevOff: 0.01, file: 'abeto_npc_male-scientist.glb', targetH: 1.70, female: false, voiceProfile: 'youth', name: '陈博士', role: '水系生态研究员', prop: 'easel', lines: ['金林水乡前塘后湖、古圳绕屋，这套自然引水系统有几百年智慧。', '北秀湖水质清澈，连白鹭和锦鲤都在这里安家了！'] },
  { x: -24.2, z: 49.6, yaw: -0.35, patrol: 0.35, scale: 0.90, elevOff: 0.00, file: 'abeto_npc_office-worker.glb', targetH: 1.74, female: false, voiceProfile: 'youth', name: '谈干事', role: '村史馆讲解员', prop: 'signpost', lines: ['今天天气真好啊，快进村展馆了解一下金林的历史吧！', '黄昏时记得回来看灯笼，整座村子亮起来就像宫崎骏动画一样。'] },

  // --- 丽先谈公祠前坪与榕荫 (Lixian Ancestral Hall Forecourt 2.0, 18.0) ---
  { x: 5.2, z: 17.8, yaw: -0.2, lockYaw: true, scale: 1.00, elevOff: 0.02, file: 'abeto_npc_oldwoman.glb', targetH: 1.38, female: true, voiceProfile: 'grandma', acc: 'palm_fan', name: '陈阿婆', role: '公祠前坪慈祥阿婆', prop: 'seated_bench', lines: ['你这只小柴犬真机灵呀，尾巴摇个不停！', '我坐在公祠门口喝杯热茶，看着大家来来往往最开心了。'] },
  { x: -1.8, z: 17.6, yaw: 0.35, lockYaw: true, scale: 0.94, elevOff: 0.085, file: 'abeto_npc_mountainman.glb', targetH: 1.12, female: false, voiceProfile: 'grandpa', name: '福伯', role: '丽先谈公祠打坐茶翁', prop: 'meditation_tea', lines: ['我们金林水乡前塘后湖，丽先谈公祠是全村香火最旺的地方。', '蒲团边刚刚沏好德庆单丛茶，有空坐下来喝一杯吧！'] },
  { x: 11.8, z: 17.5, yaw: -0.7, lockYaw: true, scale: 1.40, elevOff: 0.03, file: 'abeto_npc_fox.glb', targetH: 0.48, female: true, voiceProfile: 'spirit_fox', name: '公祠灵狐', role: '古榕树荫守护灵狐', prop: 'shrine', lines: ['呜嗷～（橘白灵狐蜷缩在大榕树荫下打盹，轻轻摇了摇大尾巴）'] },

  // --- 篮球场南侧观众席边线 (Basketball Court -24.0, 23.2): Seated Spectator Benches Facing Court! ---
  { x: -20.0, z: 23.32, yaw: 3.10, lockYaw: true, scale: 0.92, elevOff: 0.083, file: 'abeto_npc_caveman.glb', targetH: 1.42, female: false, voiceProfile: 'youth', name: '球场阿凯', role: '白T短裤篮球少年', prop: 'bench', lines: ['嘿！过来踢两脚篮球吧！球就在场地中间等你。', '我坐在场边长凳换好运动装啦，看看你的柴犬带球有多厉害！'] },
  { x: -24.2, z: 23.6, yaw: 3.10, lockYaw: true, scale: 0.92, elevOff: 0.00, file: 'abeto_npc_threekid.glb', targetH: 1.44, female: true, voiceProfile: 'girl', name: '球场阿乐', role: '潮酷运动少女', prop: 'seated_bench_drum', lines: ['哇！好可爱的柴犬呀！一起来篮球场撒欢吧！', '我坐在长凳边帮你敲醒狮小鼓加油，冲呀！'] },

  // --- 水车树屋茶亭前坪 (Waterwheel Treehouse -72, 12): Apron Chef + Woodworker! ---
  { x: -67.8, z: 18.3, yaw: 1.30, scale: 0.95, elevOff: 0.01, file: 'abeto_npc_chef.glb', targetH: 1.40, female: false, voiceProfile: 'uncle', acc: 'tea_towel', name: '梁大厨', role: '水车茶亭点心大厨', prop: 'steamer', lines: ['刚出笼的德庆竹篙粉和岭南茶果，热腾腾的可香啦！', '是不是闻着蒸笼香味走过来的？快来尝一尝吧！'] },
  { x: -60.2, z: 16.2, yaw: -1.50, scale: 0.91, elevOff: 0.01, file: 'abeto_npc_factory-worker-c.glb', targetH: 1.72, female: false, voiceProfile: 'uncle', name: '水车陈师傅', role: '古水车木作检修匠', prop: 'crate', lines: ['三座古水车从早转到晚，竹筒舀起溪水浇灌着整片稻田。', '我每天都要检查水车轴承和木支架，听着水声特别治愈！'] },

  // --- 水电站服务草坪 (Hydropower Station -69.8, -16.0): Indigo/Khaki Craftsmen! ---
  { x: -58.0, z: -13.6, yaw: -1.40, scale: 0.91, elevOff: 0.00, file: 'abeto_npc_factory-worker-a.glb', targetH: 1.73, female: false, voiceProfile: 'uncle', name: '林师傅', role: '水电站维修技师', prop: 'workbench', lines: ['水电站利用自然水力落差发电，夜晚全村的六角宫灯亮起来全靠它！', '我刚拧紧发电机螺栓，一切运转正常！'] },
  { x: -58.2, z: -17.5, yaw: -1.30, scale: 0.90, elevOff: -0.01, file: 'abeto_npc_factory-worker-b.glb', targetH: 1.77, female: false, voiceProfile: 'uncle', name: '阿华师傅', role: '古圳闸口巡检员', prop: 'crate', lines: ['引水渠的水位刚刚好，稻田和半月塘的水源源不断。', '前面山坡树荫下风特别凉快，带着柴犬去走走吧！'] },

  // --- 北秀亭湖畔与渡口 (Beixiu Pavilion -9, -57.8): Lute Musician + Boat Craftsman + Perched Owl! ---
  { x: -9.8, z: -53.2, yaw: 3.00, lockYaw: true, scale: 0.90, elevOff: 0.06, file: 'abeto_npc_musician.glb', targetH: 1.56, female: false, voiceProfile: 'grandpa', name: '阿明伯', role: '北秀湖畔弹唱老艺人', prop: 'musicstool', lines: ['坐在北秀湖边弹上一曲岭南小调，微风拂面最是惬意！', '打开声音就能听到我的现场拨弦演奏，慢慢享受金林时光吧！'] },
  { x: -5.2, z: -52.4, yaw: 2.80, scale: 0.95, elevOff: 0.00, file: 'abeto_npc_diver.glb', targetH: 0.98, female: false, voiceProfile: 'uncle', acc: 'bamboo_hat', name: '修船阿海', role: '北秀湖乌篷船匠', prop: 'fishing', lines: ['北秀湖水清澈见底，锦鲤成群结队在乌篷船边游来游去！', '我刚修好渡口的木船和船桨，湖面风平浪静最适合拍明信片。'] },
  { x: -4.5, z: -58.0, yaw: -0.4, lockYaw: true, scale: 0.85, elevOff: 1.33, file: 'abeto_npc_owl.glb', targetH: 0.50, female: false, voiceProfile: 'spirit_owl', name: '北秀猫头鹰', role: '北秀亭栖木夜枭', prop: 'perch', lines: ['咕咕～（猫头鹰稳稳停在雕花木栖桩上，神气地俯瞰北秀湖）'] },

  // --- 东村田园菜圃 (East Canal Garden 41.2, 9.0): Straw-Hat Gardener Girl! ---
  { x: 44.2, z: 9.2, yaw: -2.60, lockYaw: true, scale: 0.95, elevOff: 0.06, file: 'abeto_npc_young-lady.glb', targetH: 1.06, female: true, voiceProfile: 'girl', name: '园艺阿梅', role: '草帽背带裤花农姑娘', prop: 'picnic', lines: ['我戴着草帽刚给菜园和花圃浇完水，满院都是泥土清香！', '东边青砖古巷很凉爽，走过去还能听到古圳潺潺的流水声。'] },

  // --- 彩虹楼梯临湖草坪 (Rainbow Stairs Dry Lakeside Lawn -93.8, -36.2): Lakeside Lingnan Painter! ---
  { x: -93.8, z: -36.2, yaw: 0.7, lockYaw: true, scale: 0.92, elevOff: 0.14, file: 'abeto_npc_alien.glb', targetH: 1.24, female: false, voiceProfile: 'youth', acc: 'bamboo_hat', name: '采风画师阿远', role: '临湖躺椅写生画师', prop: 'crystal', lines: ['我搬张竹躺椅在北秀湖边晒太阳写生，金林水乡的午后光影怎么画都画不腻！', '这座古村虽然不大，但满村都是烟火气和人情味，我决定长住下来慢慢画！'] },
];

export const npcIdForSpec = (spec, i) =>
  spec.editId || ('npc:' + (spec.file ? spec.file.replace('abeto_npc_', '').replace('.glb', '') : i));

export function landmarkSites(edits) {
  return ALL_NPC_SPECS.flatMap((spec, index) => {
    const id = npcIdForSpec(spec, index);
    const override = edits?.overrides?.[id];
    if (override?.deleted) return [];
    const { x, z, yaw, prop, name, file } = { ...spec, ...override };
    const scale = override?.scale ?? 1;
    const { fwdDist, sideDist, isCentered } = propPlacement(prop, scale);
    const px = x + Math.sin(yaw) * fwdDist + Math.cos(yaw) * sideDist;
    const pz = z + Math.cos(yaw) * fwdDist - Math.sin(yaw) * sideDist;
    return [{ id, name, file, x, z, yaw, scale, prop, px, pz, isCentered }];
  });
}

// Keep the original seats and static props clear throughout the idle cycle.
// A patrolling villager only reserves the area at their home and their prop.
export function clearNpcPlanting(mask, edits) {
  for (const { x, z, scale, prop, px, pz, isCentered } of landmarkSites(edits)) {
    const radius = (prop === 'crystal' ? 1.10 : isCentered ? 0.85 : 0.42) * scale;
    mask.rect(x, z, radius, radius);
    if (!isCentered) mask.rect(px, pz, 0.45 * scale, 0.45 * scale);
  }
  for (const obj of edits?.added || []) {
    if (obj.category !== 'npc' || obj.deleted) continue;
    const r = 0.6 * (obj.scale ?? 1);
    mask.rect(obj.x, obj.z, r, r);
  }
}
