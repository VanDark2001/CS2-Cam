<script setup>
import { assetUrl } from '../lib/presentation'
import { killfeedIcons } from '../lib/killfeedFlags'
defineProps({ flags: { type: Array, default: () => [] } })
</script>
<template>
  <span v-for="flag in flags" :key="flag.kind" class="kill-condition" :title="flag.label">
    <img :src="assetUrl(killfeedIcons[flag.kind])" :alt="flag.label" />
  </span>
</template>
<style scoped>
.kill-condition { display:inline-flex; flex:0 0 16px; width:16px; height:16px; align-items:center; }
.kill-condition img { display:block; width:100%; height:100%; object-fit:contain; filter:brightness(0) invert(1); }
</style>
