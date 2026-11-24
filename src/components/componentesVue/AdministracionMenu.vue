<template>
  <Teleport to="body"><dialog ref="dialog" class="administracion" aria-labelledby="admin-title" @cancel.prevent="$emit('close')">
    <header><h2 id="admin-title">Administración</h2><button type="button" @click="$emit('close')">Cerrar</button></header>
    <nav aria-label="Secciones de administración"><button type="button" @click="$emit('select', 'catalogo')">Catálogo de Placas</button>
      <button type="button" @click="$emit('select', 'topologia')">Topología</button></nav>
  </dialog></Teleport>
</template>
<script setup>
import { ref, onMounted, onBeforeUnmount } from 'vue';
defineEmits(['select', 'close']);
const dialog = ref(null); let previous;
onMounted(() => { previous = document.activeElement; dialog.value.showModal(); });
onBeforeUnmount(() => { dialog.value?.close(); previous?.focus?.(); });
</script>
<style scoped>
.administracion { width: min(500px, 90vw); border: 0; border-radius: 12px; padding: 24px; color: #243a50; background: white; }.administracion::backdrop { background: #081625b3; }header { display: flex; gap: 16px; align-items: center; justify-content: space-between; }h2 { margin: 0; }nav { display: grid; gap: 14px; margin-top: 24px; }button { font: inherit; color: #243a50; background: #f5f7f9; padding: 12px; border: 1px solid #9aa8b3; border-radius: 6px; cursor: pointer; }button:focus-visible { outline: 3px solid #2376ab; outline-offset: 2px; }
</style>
