const enabled = value => value === true || value === 1 || value === '1' || value === 'true'
const any = (data, keys) => keys.some(key => enabled(data[key]))

// Native Source 2 names plus older importer spellings. Missing flags stay off;
// in particular a blinded victim is not evidence of a blinded attacker.
export function killfeedFlags(data = {}) {
  return [
    ['smoke', '穿烟击杀', any(data, ['thrusmoke', 'thru_smoke', 'through_smoke', 'throughSmoke'])],
    ['wall', '穿墙击杀', Number(data.penetrated ?? data.penetrated_objects ?? data.penetratedObjects ?? 0) > 0],
    ['air', '空中击杀', any(data, ['attackerinair', 'attacker_in_air', 'attackerInAir'])],
    ['blind', '致盲状态下击杀', any(data, ['attackerblind', 'attacker_blind', 'attackerBlind'])],
    ['noscope', '未开镜击杀', any(data, ['noscope', 'no_scope', 'noScope'])],
    ['flash', '闪光助攻', any(data, ['assistedflash', 'assisted_flash', 'assistedFlash'])],
  ].filter(([, , active]) => active).map(([kind, label]) => ({ kind, label }))
}

export const isHeadshot = data => any(data, ['headshot', 'head_shot', 'headshot_bool'])

export const killfeedIcons = {
  smoke: '/killfeed/smoke_kill.svg', wall: '/killfeed/penetrate.svg',
  air: '/killfeed/inairkill.svg', blind: '/killfeed/blind_kill.svg',
  noscope: '/killfeed/noscope.svg', flash: '/weapons-flat/flashbang.svg',
}
