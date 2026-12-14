<script lang="ts" module>
  // Lucide icons, imported one by one so only these end up in the bundle.
  import Volume2 from '@lucide/svelte/icons/volume-2';
  import VolumeX from '@lucide/svelte/icons/volume-x';
  import LogOut from '@lucide/svelte/icons/log-out';
  import House from '@lucide/svelte/icons/house';
  import Eye from '@lucide/svelte/icons/eye';
  import Copy from '@lucide/svelte/icons/copy';
  import Check from '@lucide/svelte/icons/check';
  import Play from '@lucide/svelte/icons/play';
  import Pause from '@lucide/svelte/icons/pause';
  import Bot from '@lucide/svelte/icons/bot';
  import Crown from '@lucide/svelte/icons/crown';
  import WifiOff from '@lucide/svelte/icons/wifi-off';
  import Minus from '@lucide/svelte/icons/minus';
  import Plus from '@lucide/svelte/icons/plus';
  import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
  import Timer from '@lucide/svelte/icons/timer';
  import Goal from '@lucide/svelte/icons/goal';
  import Users from '@lucide/svelte/icons/users';
  import Gamepad from '@lucide/svelte/icons/gamepad-2';
  import MapIcon from '@lucide/svelte/icons/map';
  import Maximize from '@lucide/svelte/icons/maximize';
  import Minimize from '@lucide/svelte/icons/minimize';

  const ICONS = {
    sound: Volume2,
    mute: VolumeX,
    exit: LogOut,
    home: House,
    eye: Eye,
    copy: Copy,
    check: Check,
    play: Play,
    pause: Pause,
    bot: Bot,
    crown: Crown,
    wifi: WifiOff,
    minus: Minus,
    plus: Plus,
    restart: RotateCcw,
    timer: Timer,
    goal: Goal,
    users: Users,
    gamepad: Gamepad,
    map: MapIcon,
    maximize: Maximize,
    minimize: Minimize,
  };
  export type IconName = keyof typeof ICONS;
</script>

<script lang="ts">
  let { name, size = 18, class: cls = '' }: { name: IconName; size?: number; class?: string } = $props();
  const Cmp = $derived(ICONS[name]);
</script>

<Cmp {size} strokeWidth={2} class={cls} aria-hidden="true" />
