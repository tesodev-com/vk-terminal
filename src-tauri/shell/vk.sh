if [ -n "$VK_ENV" ]; then ENV=$VK_ENV; export ENV; unset VK_ENV; [ -r "$ENV" ] && . "$ENV"; else unset ENV; fi
_vk_a=$(printf '\033]6977;'); _vk_z=$(printf '\007')
_vk_o=; _vk_c=
case $(readlink /proc/$$/exe 2>/dev/null) in *busybox*) _vk_o='\['; _vk_c='\]';; esac
[ -n "$BASH_VERSION" ] && _vk_o='\[' && _vk_c='\]'
vk() { for _vk_f; do case $_vk_f in /*|http*://*) ;; *) _vk_f=$PWD/$_vk_f;; esac; printf '\033]6977;o;%s\007' "$_vk_f"; done; }
PS1="$_vk_o${_vk_a}p;\$?${_vk_z}${_vk_a}d;\$PWD$_vk_z$_vk_c${PS1:-\$ }"
printf '\033]6977;s;sh:0\007'
