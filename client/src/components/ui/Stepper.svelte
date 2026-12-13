<script lang="ts">
  import Icon from './Icon.svelte';
  // Compact − value + control. Read-only (just the value) when `disabled`.
  let {
    value,
    min = 0,
    max,
    label,
    disabled = false,
    onchange,
  }: { value: number; min?: number; max: number; label: string; disabled?: boolean; onchange: (delta: 1 | -1) => void } = $props();
</script>

<div class="inline-flex items-center gap-1" role="group" aria-label={label}>
  {#if !disabled}
    <button
      class="grid size-7 place-items-center rounded-md border border-line text-[15px] leading-none text-muted enabled:hover:border-line-strong enabled:hover:text-text disabled:opacity-35"
      aria-label="Remove {label}"
      disabled={value <= min}
      onclick={() => onchange(-1)}><Icon name="minus" size={14} /></button
    >
  {/if}
  <span class="min-w-6 text-center font-display text-[15px] font-semibold tabular" aria-live="polite">{value}</span>
  {#if !disabled}
    <button
      class="grid size-7 place-items-center rounded-md border border-line text-[15px] leading-none text-muted enabled:hover:border-line-strong enabled:hover:text-text disabled:opacity-35"
      aria-label="Add {label}"
      disabled={value >= max}
      onclick={() => onchange(1)}><Icon name="plus" size={14} /></button
    >
  {/if}
</div>
