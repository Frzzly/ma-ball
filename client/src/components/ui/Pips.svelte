<script lang="ts">
  let { value, max, color }: { value: number; max: number; color: string } = $props();
</script>

<div class="flex gap-[3px]" role="meter" aria-valuenow={value} aria-valuemin={0} aria-valuemax={max} aria-label="Lives">
  {#each { length: max } as _, i}
    <span
      class="h-1.5 flex-1 rounded-full transition-colors duration-300"
      style:background-color={i < value ? color : '#232c38'}
    ></span>
  {/each}
</div>
