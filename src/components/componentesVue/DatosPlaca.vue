<template>
  <section class="placa" aria-label="Datos de la placa">
    <details @toggle="abrir">
      <summary>Datos de la placa</summary>
      <p v-if="!idFuente">La fuente todavía no tiene un registro guardado. La vista previa de una muestra no crea la ficha.</p>
      <template v-else>
        <p>Últimos metadatos válidos reportados durante la ingestión normal. Son independientes del borrador y de sus publicaciones.</p>
        <button type="button" :disabled="cargando || !autorizado" @click="cargar(false)">Actualizar datos de la placa</button>
        <p v-if="cargando" role="status">Consultando datos de la placa…</p>
        <p v-if="error" role="alert">{{ error }}</p>
        <template v-if="ficha">
          <div class="table-scroll"><table><thead><tr><th>Metadato</th><th>Último valor válido</th><th>Observado</th></tr></thead>
            <tbody><tr v-for="campo in ficha.actuales" :key="campo.campo"><th scope="row">{{ etiquetasPlaca[campo.campo] }}</th><td>{{ campo.valor ?? 'Desconocido' }}</td><td>{{ fecha(campo.observada_en) }}</td></tr></tbody></table></div>
          <h4>Historial de cambios</h4><p v-if="!ficha.historial.length">Sin cambios registrados.</p>
          <div v-else class="table-scroll"><table><thead><tr><th>Metadato</th><th>Valor anterior</th><th>Nuevo valor</th><th>Observado</th></tr></thead>
            <tbody><tr v-for="item in ficha.historial" :key="item.id"><th scope="row">{{ etiquetasPlaca[item.campo] }}</th><td>{{ item.valor_anterior ?? 'Desconocido' }}</td><td>{{ item.valor_nuevo }}</td><td>{{ fecha(item.observada_en) }}</td></tr></tbody></table></div>
          <button v-if="ficha.hay_mas" type="button" :disabled="cargando || !autorizado" @click="cargar(true)">Ver cambios anteriores</button>
        </template>
      </template>
    </details>
    <section v-if="previa" class="preview" aria-label="Vista previa de metadatos">
      <h4>Vista previa de la muestra · sin guardar</h4>
      <p>Estos valores no modifican la ficha. Una versión ausente es desconocida; no se deduce del nombre del programa.</p>
      <div class="table-scroll"><table><thead><tr><th>Metadato</th><th>Valor de la muestra</th><th>Observado</th></tr></thead>
        <tbody><tr v-for="item in previa" :key="item.campo"><th scope="row">{{ etiquetasPlaca[item.campo] }}</th><td>{{ item.valor ?? (item.estado === 'invalido' ? 'Valor inválido; se ignora' : 'Desconocido') }}</td><td>{{ fecha(item.observada_en) }}</td></tr></tbody></table></div>
    </section>
  </section>
</template>
<script setup>
import { onBeforeUnmount, ref, watch } from 'vue';
import { etiquetasPlaca } from '@/helpers/placaTelemetria';
import { useDatosPlaca } from '@/composables/useDatosPlaca';
const props = defineProps({ idFuente: { type: String, default: '' }, previa: { type: Array, default: null }, autorizado: Boolean });
const emit = defineEmits(['denegado']);
const abierto = ref(false);
const { ficha, cargando, error, cargar, cerrar } = useDatosPlaca({ idFuente: () => props.idFuente,
  autorizado: () => props.autorizado, alDenegar: () => emit('denegado') });
const fecha = value => value === null || value === undefined ? 'Sin observación' : new Date(value).toLocaleString('es-AR');
function abrir(event) { abierto.value = event.target.open; if (abierto.value && !ficha.value) cargar(); }
watch(() => props.idFuente, () => { if (abierto.value) cargar(); });
onBeforeUnmount(cerrar);
</script>
<style scoped>
.placa { border: 1px solid #c8d4dd; border-radius: 8px; padding: 14px; margin: 20px 0; min-width: 0; color: #243a50; }
summary { font-weight: bold; cursor: pointer; }p { font-size: .9rem; }h4 { margin-bottom: 8px; }.preview { margin-top: 16px; padding-top: 12px; border-top: 1px solid #c8d4dd; }
.table-scroll { overflow: auto; max-height: 360px; margin: 12px 0; overscroll-behavior: contain; touch-action: pan-x pan-y; }
table { border-collapse: collapse; width: 100%; text-align: left; font-size: .85rem; }th, td { padding: 8px; border-bottom: 1px solid #d4dde4; overflow-wrap: anywhere; min-width: 130px; }thead { background: #edf2f6; }
button { font: inherit; border: 1px solid #9aa8b3; border-radius: 6px; padding: 8px 12px; background: #f5f7f9; color: #243a50; cursor: pointer; }button:disabled { opacity: .5; cursor: default; }
summary:focus-visible, button:focus-visible { outline: 3px solid #2376ab; outline-offset: 2px; }
</style>
