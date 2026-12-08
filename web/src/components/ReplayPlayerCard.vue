<script setup>
import { computed } from 'vue'
import { assetUrl } from '../lib/presentation'

const props = defineProps({
  player: { type: Object, required: true },
  roundStats: { type: Object, default: () => ({ kills: 0, headshots: 0 }) },
  mirrorWeapon: { type: Boolean, default: false },
  selected: { type: Boolean, default: false },
  focused: { type: Boolean, default: false },
  weaponIcon: { type: String, default: '' },
  equipment: { type: Array, default: () => [] },
  radarNumber: { type: String, default: '' },
  radarColor: { type: String, default: '#e5efec' },
})
const emit = defineEmits(['toggle'])
const disconnected = computed(() => Boolean(props.player.disconnected))
const dead = computed(() => props.player.alive === false || (props.player.health != null && Number(props.player.health) <= 0))
const health = computed(() => props.player.health == null || !Number.isFinite(Number(props.player.health)) ? null : Math.max(0, Math.min(100, Number(props.player.health))))
const armor = computed(() => props.player.armor == null || !Number.isFinite(Number(props.player.armor)) ? null : Math.max(0, Math.min(100, Number(props.player.armor))))
const helmet = computed(() => {
  let inventory = props.player.inventory
  if (typeof inventory === 'string') { try { inventory = JSON.parse(inventory) } catch { return null } }
  if (!Array.isArray(inventory)) return null
  return inventory.some(item => /^(?:item_)?helmet$/i.test(String(typeof item === 'string' ? item : item?.name || item?.item || item?.classname || '')))
})
const armorIcon = computed(() => assetUrl(`/weapons-flat/${helmet.value ? 'armor_helmet' : 'armor'}.svg`))
const armorLabel = computed(() => `${helmet.value ? '护甲加头盔' : helmet.value === false ? '护甲' : '护甲（头盔状态未知）'} · ${armor.value == null ? '剩余护甲未知' : `剩余 ${armor.value}%`}`)
const killStars = computed(() => Array.from({ length: Math.min(5, Math.max(0, Number(props.roundStats?.kills) || 0)) }))
const stats = computed(() => {
  const old = props.player.kda ? String(props.player.kda).split(/[/-]/) : []
  return [props.player.kills ?? old[0] ?? '—', props.player.deaths ?? old[1] ?? '—', props.player.assists ?? old[2] ?? '—']
})
const equipmentSlots = ['hegrenade', 'flashbang', 'smokegrenade', 'incgrenade', 'defuser', 'c4']
const equipmentNames = { hegrenade: '高爆手雷', flashbang: '闪光弹', smokegrenade: '烟雾弹', incgrenade: '燃烧弹', defuser: '拆弹器', c4: 'C4 炸弹' }
</script>

<template>
  <article class="replay-player-card" :class="{ dead, disconnected, selected, focused }" :style="{ '--player-color': radarColor }" role="button" tabindex="0" :aria-label="`选择 ${player.name || player.steamid} 的 POV`" :aria-pressed="selected" @click="emit('toggle', player.steamid)" @keydown.enter.prevent="!$event.repeat && emit('toggle', player.steamid)" @keydown.space.prevent="!$event.repeat && emit('toggle', player.steamid)">
    <div class="player-identity">
      <div class="player-number" :title="`SteamID: ${player.steamid}`" :aria-label="`地图编号 ${radarNumber || '未知'}`">{{ radarNumber || '—' }}</div>
      <div class="player-name" :title="`${player.name} · ${player.steamid}`">{{ player.name || player.steamid }}</div>
      <div class="player-selection-label" :class="{focused}" aria-hidden="true">{{ focused ? '当前' : 'POV' }}</div>
      <div v-if="disconnected" class="player-disconnected" title="玩家已掉线">⨯</div><div class="player-money">{{ player.money != null ? `$${Number(player.money).toLocaleString()}` : '$—' }}</div>
    </div>
    <div class="player-health-track" :aria-label="`血量 ${health ?? '未知'}`"><div class="player-health-fill" :style="{ width: `${dead ? 0 : health ?? 0}%` }"></div></div>
    <div class="player-loadout">
      <div class="player-armor" :title="armorLabel" role="img" :aria-label="armorLabel">
        <img class="armor-outline" :src="armorIcon" alt="" aria-hidden="true">
        <img class="armor-fill" :src="armorIcon" alt="" aria-hidden="true" :style="{clipPath:`inset(${100-(armor ?? 0)}% 0 0 0)`}">
      </div>
      <div class="player-weapon" :title="player.weapon || '未持枪'">
        <img v-if="weaponIcon" :class="{ mirrored: mirrorWeapon }" :src="weaponIcon" :alt="player.weapon">
        <div v-else>{{ player.weapon || '未持枪' }}</div>
      </div>
      <div class="player-equipment" aria-label="携带道具">
        <div v-for="item in equipmentSlots" :key="item" class="player-equipment-slot">
          <img v-if="equipment.includes(item)" :src="assetUrl(`/weapons-flat/${item}.svg`)" :alt="equipmentNames[item]" :title="equipmentNames[item]">
        </div>
      </div>
    </div>
    <div class="player-details">
      <div class="player-kad" title="击杀 / 助攻 / 死亡" :aria-label="`击杀 ${stats[0]}，助攻 ${stats[2]}，死亡 ${stats[1]}`">K/A/D <strong>{{ stats[0] }}/{{ stats[2] }}/{{ stats[1] }}</strong></div>
      <div class="player-round-kills" :title="`本回合击杀 ${roundStats?.kills || 0} 人`" :aria-label="`本回合击杀 ${roundStats?.kills || 0} 人`">{{ killStars.length ? `★ ${roundStats.kills}` : '' }}</div>
      <div class="player-state">{{ dead ? '阵亡' : `${health ?? '—'} HP` }}</div>
    </div>
  </article>
</template>

<style scoped>
.replay-player-card { display:grid; grid-template-rows:17px 3px 20px 14px; gap:4px; min-width:0; min-height:0; height:80px; padding:6px 7px; margin:0; box-sizing:border-box; position:relative; border:1px solid transparent; border-bottom-color:#ffffff0b; background:transparent; font:10px/1.2 Inter,"Microsoft YaHei",sans-serif; color:#c6cbc8; cursor:pointer; transition:border-color .15s,background .15s; }
.replay-player-card:hover { background:#ffffff06; }
.replay-player-card.selected { border-color:var(--color-brand,#c6ca4c); background:#c6ca4c09; box-shadow:inset 0 0 0 1px #c6ca4c18; }
.replay-player-card:focus-visible { outline:2px solid #e9e7e4; outline-offset:-2px; }
.replay-player-card.dead { opacity:.45; }
.replay-player-card.disconnected { opacity:.62; border-style:dashed; }
.player-disconnected { color:#f0b45b; font-weight:700; text-align:center; }
.replay-player-card.dead.selected { opacity:1; }
.replay-player-card.dead.selected .player-loadout,.replay-player-card.dead.selected .player-details { opacity:.55; }
.player-identity { display:grid; grid-template-columns:12px minmax(0,1fr) 20px auto; gap:4px; align-items:center; min-width:0; }
.player-number { font-size:8px; color:var(--player-color); text-align:center; background:#ffffff08; border-radius:2px; }
.player-name { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-size:10px; font-weight:700; color:#e9e7e4; }
.player-selection-label { visibility:hidden; color:var(--color-brand,#c6ca4c); font-size:7px; text-align:center; }
.selected .player-selection-label { visibility:visible; }
.player-selection-label.focused { visibility:visible; }
.replay-player-card.focused { border-color:#e9e7e4; background:#e9e7e40b; box-shadow:inset 3px 0 var(--player-color); }
.replay-player-card.focused.dead { opacity:.8; }
.player-money { color:#a5aca5; font:600 10px/1.2 "Barlow Condensed",Inter,sans-serif; font-variant-numeric:tabular-nums; white-space:nowrap; }
.player-health-track { height:3px; background:#ffffff10; overflow:hidden; border-radius:1px; }
.player-health-fill { height:100%; background:var(--player-color); }
.player-loadout { display:grid; grid-template-columns:29px minmax(25px,1fr) 84px; align-items:center; gap:5px; min-width:0; }
.player-armor { position:relative; width:28px; height:18px; justify-self:start; }
.player-armor img { position:absolute; inset:0; display:block; width:100%; height:100%; object-fit:contain; filter:brightness(0) invert(1); }
.player-armor .armor-outline { opacity:.2; }
.player-armor .armor-fill { opacity:1; }
.player-weapon { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-size:8px; color:#a5afaa; }
.player-weapon img { display:block; width:48px; max-width:100%; height:17px; object-fit:contain; object-position:left center; filter:brightness(0) invert(1); opacity:.85; }
.player-weapon img.mirrored { transform:scaleX(-1); }
.player-equipment { display:grid; grid-template-columns:repeat(6,minmax(0,1fr)); align-items:center; min-width:0; }
.player-equipment-slot { display:flex; align-items:center; justify-content:center; height:17px; min-width:0; }
.player-equipment img { display:block; width:12px; max-width:100%; height:14px; object-fit:contain; filter:brightness(0) invert(1); opacity:.78; }
.player-details { display:grid; grid-template-columns:auto minmax(0,1fr) auto; align-items:center; gap:4px; min-width:0; font-size:8px; color:#86918b; font-variant-numeric:tabular-nums; }
.player-kad { white-space:nowrap; }
.player-kad strong { color:#b7c0b8; font-size:9px; font-weight:500; }
.player-round-kills { min-width:0; text-align:right; color:var(--player-color); white-space:nowrap; }
.player-state { text-align:right; white-space:nowrap; }
@media(max-width:1250px) and (min-width:1101px) {
  .player-loadout { grid-template-columns:25px minmax(20px,1fr) 72px; gap:3px; }
  .player-equipment img { width:10px; }
  .player-money { font-size:9px; }
}
@media(max-width:440px) {
  .player-loadout { grid-template-columns:25px minmax(18px,1fr) 66px; gap:2px; }
  .player-equipment img { width:10px; }
  .player-identity { grid-template-columns:10px minmax(0,1fr) 16px auto; gap:2px; }
  .player-name,.player-money { font-size:9px; }
}
</style>
