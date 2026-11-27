<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { inkButtonLabel, observeInkFocus, runInkTransition, waitForInkLayer, type InkMode, type InkOptions } from './inkTransition';
import './ink-switch.css';

const props = withDefaults(defineProps<{ modelValue?: InkMode; options?: InkOptions }>(), { modelValue: 'setting' });
const emit = defineEmits<{ (event: 'update:modelValue', mode: InkMode): void; (event: 'change', mode: InkMode): void }>();
const mode = ref<InkMode>(props.modelValue);
const shell = ref<HTMLElement>();
const overlay = ref<HTMLElement>();
const writing = ref<HTMLElement>();
const setting = ref<HTMLElement>();
const button = ref<HTMLButtonElement>();
const busy = ref(false);
let animation: AbortController | undefined;
let pendingMode: InkMode | undefined;
let monitors: Record<InkMode, ReturnType<typeof observeInkFocus>> | undefined;

onMounted(() => {
  monitors = { writing: observeInkFocus(writing.value!), setting: observeInkFocus(setting.value!) };
});
onBeforeUnmount(() => {
  animation?.abort();
  monitors?.writing.destroy();
  monitors?.setting.destroy();
});

async function change(target: InkMode, notify: boolean) {
  if (target === mode.value || animation || !shell.value || !overlay.value) return;
  const current = new AbortController();
  animation = current;
  busy.value = true;
  try {
    await runInkTransition(shell.value, overlay.value, async () => {
      mode.value = target;
      if (notify) emit('update:modelValue', target);
      emit('change', target);
      await nextTick();
    }, current.signal, props.options, button.value);
  } finally {
    if (!current.signal.aborted) {
      const layer = mode.value === 'writing' ? writing.value : setting.value;
      if (layer) await waitForInkLayer(layer, current.signal);
      busy.value = false;
      await nextTick();
      if (!current.signal.aborted && !monitors?.[mode.value].restore()) button.value?.focus({ preventScroll: true });
    }
    animation = undefined;
    const pending = pendingMode;
    pendingMode = undefined;
    if (pending && !current.signal.aborted) void change(pending, false);
  }
}

watch(() => props.modelValue, target => {
  if (animation) pendingMode = target;
  else void change(target, false);
});
</script>

<template>
  <div ref="shell" class="ink-switch">
    <div ref="setting" class="ink-switch-layer" :data-inactive="mode !== 'setting' ? '' : undefined" :inert.prop="busy || mode !== 'setting'"><slot name="setting" /></div>
    <div ref="writing" class="ink-switch-layer" :data-inactive="mode !== 'writing' ? '' : undefined" :inert.prop="busy || mode !== 'writing'"><slot name="writing" /></div>
    <button ref="button" type="button" class="ink-switch-button ink-switch-control" data-ink-switch :data-ink-target="mode === 'writing' ? 'setting' : 'writing'" :aria-disabled="busy"
      @click="change(mode === 'writing' ? 'setting' : 'writing', true)">
      {{ inkButtonLabel(mode === 'writing' ? 'setting' : 'writing') }}
    </button>
    <div ref="overlay" class="ink-switch-overlay" aria-hidden="true"><div class="ink-switch-ink" /></div>
  </div>
</template>
