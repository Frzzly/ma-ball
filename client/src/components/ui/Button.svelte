<script lang="ts">
  import type { Snippet } from 'svelte';
  import type { HTMLButtonAttributes } from 'svelte/elements';

  type Props = HTMLButtonAttributes & {
    variant?: 'primary' | 'secondary' | 'ghost';
    size?: 'sm' | 'md' | 'lg';
    block?: boolean;
    children: Snippet;
    ref?: HTMLButtonElement;
  };
  let { variant = 'secondary', size = 'md', block = false, children, class: cls = '', type = 'button', ref = $bindable(), ...rest }: Props = $props();

  const variants = {
    primary: 'glow-accent disabled:shadow-none font-display tracking-wide bg-accent text-accent-ink hover:brightness-110 active:brightness-95 disabled:bg-raised disabled:text-faint',
    secondary: 'bg-raised text-text border border-line hover:border-line-strong hover:bg-[#1c2430] disabled:text-faint',
    ghost: 'text-muted hover:text-text hover:bg-raised disabled:text-faint',
  };
  const sizes = {
    sm: 'h-8 px-3 text-[13px] gap-1.5 rounded-lg',
    md: 'h-10 px-4 text-sm gap-2 rounded-[10px]',
    lg: 'h-12 px-5 text-[15px] gap-2 rounded-xl',
  };
</script>

<button
  bind:this={ref}
  {type}
  {...rest}
  class={[
    'inline-flex items-center justify-center font-semibold whitespace-nowrap transition-[background-color,border-color,color,filter] duration-150 disabled:cursor-not-allowed no-select',
    variants[variant],
    sizes[size],
    block && 'w-full',
    cls,
  ]}
>
  {@render children()}
</button>
