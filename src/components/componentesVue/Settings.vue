<template>
  <button v-if="allowed" type="button" class="settings-button" aria-label="Administración"
    title="Administración" aria-haspopup="dialog" @click="view = 'menu'">
    <SettingsButtom aria-hidden="true" focusable="false" />
  </button>
  <AdministracionMenu v-if="allowed && view === 'menu'" @select="view = $event" @close="view = null" />
  <TelemetriaCatalogoModal v-if="allowed && view === 'catalogo'" @close="view = null" />
  <TopologiaModal v-if="allowed && view === 'topologia'" @close="view = null" />
</template>

<script setup>
import SettingsButtom from "@/components/icons/SettingsButtom.vue";
import { computed, defineAsyncComponent, ref, watch } from 'vue';


import { useDataUserStore } from "@/stores/dataUserStore";

import { puedeAdministrarCatalogo } from '@/helpers/telemetriaCatalogo';
const TelemetriaCatalogoModal = defineAsyncComponent(() => import('./TelemetriaCatalogoModal.vue'));
const TopologiaModal = defineAsyncComponent(() => import('./TopologiaModal.vue'));
const AdministracionMenu = defineAsyncComponent(() => import('./AdministracionMenu.vue'));
const dataUserStore = useDataUserStore();
const allowed = computed(() => puedeAdministrarCatalogo(dataUserStore.dataUser?.rol));
const view = ref(null);
watch(allowed, value => { if (!value) view.value = null; });

</script>

<style scoped>
.settings-button { display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; padding: 2px; border: 0; border-radius: 4px; background: transparent; cursor: pointer; }
.settings-button svg { width: 35pt; height: 35pt; }
.settings-button:hover { opacity: .8; }
.settings-button:focus-visible { outline: 2px solid #bcbcbc; outline-offset: 3px; }
</style>
