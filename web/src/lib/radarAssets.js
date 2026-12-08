// New assets use the matching resource/overviews settings from the local CS2 VPK.
export const radarMetadata = {
  de_cache: { x: -2000, y: 3250, scale: 5.5 },
  de_ancient: { x: -2953, y: 2164, scale: 5 },
  de_mirage: { x: -3230, y: 1713, scale: 5 },
  de_inferno: { x: -2087, y: 3870, scale: 4.9 },
  de_dust2: { x: -2476, y: 3239, scale: 4.4 },
  de_anubis: { x: -2796, y: 3328, scale: 5.22 },
  de_nuke: { x: -3453, y: 2887, scale: 7 },
  de_overpass: { x: -4831, y: 1781, scale: 5.2 },
  de_train: { x: -2308, y: 2078, scale: 4.082077 },
  de_vertigo: { x: -3168, y: 1762, scale: 4 },
}

// Nuke's lower overview contains large empty margins. The crop is applied
// only to rendering; world coordinates still use the original overview.
export const radarCrops = {
  // Focus the inset on Nuke's lower-floor rooms instead of the full-map shell.
  de_nuke: { x: 280, y: 304, width: 650, height: 496 },
}

// Tight room bounds plus marker padding. The display fits this aspect ratio
// uniformly; square source textures do not require a square display viewport.
export const radarViewports = {
  de_ancient: { x: 111, y: 61, width: 778, height: 892 },
  de_anubis: { x: 136, y: 11, width: 766, height: 990 },
  de_cache: { x: 15, y: 160, width: 966, height: 731 },
  de_dust2: { x: 38, y: 0, width: 952, height: 1021 },
  de_inferno: { x: 54, y: 50, width: 934, height: 915 },
  de_mirage: { x: 89, y: 141, width: 870, height: 749 },
  de_nuke: { x: 47, y: 264, width: 968, height: 523 },
  de_overpass: { x: 147, y: 4, width: 804, height: 1020 },
  de_train: { x: 13, y: 53, width: 1008, height: 919 },
  de_vertigo: { x: 112, y: 129, width: 721, height: 754 },
}

export function fitRadarViewport(crop, width, height) {
  const scale = Math.min(width / crop.width, height / crop.height)
  const viewWidth = width / scale, viewHeight = height / scale
  return { x: crop.x - (viewWidth - crop.width) / 2, y: crop.y - (viewHeight - crop.height) / 2, width: viewWidth, height: viewHeight }
}

export function radarLayout(map, availableWidth, availableHeight, stacked = false, mainFloor = 'upper') {
  const upper = radarViewports[map] || { width:1024, height:1024 }
  const crop = map === 'de_nuke' && mainFloor === 'lower' ? radarCrops.de_nuke : upper
  const inset = mainFloor === 'lower' ? upper : radarCrops.de_nuke
  const dual = map === 'de_nuke', lowerRatio = .44, gap = dual ? 8 : 0
  const aspectHeight = crop.height / crop.width + (dual ? lowerRatio * inset.height / inset.width : 0)
  const width = Math.max(1, (stacked ? availableWidth : Math.min(availableWidth, (Math.max(1, availableHeight) - gap) / aspectHeight)))
  const mainHeight = width * crop.height / crop.width
  return { width, mainHeight, height: mainHeight + (dual ? width * lowerRatio * inset.height / inset.width + gap : 0), lowerWidth: width * lowerRatio }
}

export function isRadarImage(image) {
  return Boolean(image?.complete && image.naturalWidth >= 1024 && image.naturalWidth === image.naturalHeight)
}
