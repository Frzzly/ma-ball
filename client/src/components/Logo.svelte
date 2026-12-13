<script lang="ts">
  let { size = 40 }: { size?: number } = $props();
</script>

<svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
  <path fill="#11161d" d="M20 2h24l18 18v24L44 62H20L2 44V20z" />
  <path fill="none" stroke="#3be38a" stroke-width="4" d="M21.5 6h21L58 21.5v21L42.5 58h-21L6 42.5v-21z" />
  <circle cx="32" cy="32" r="9" fill="#e8edf3" />
  <circle cx="32" cy="32" r="3.5" fill="#11161d" />
</svg>
