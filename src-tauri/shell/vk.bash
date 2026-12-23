_vk_dir=$VK_DIR; unset VK_DIR
if [ -n "$VK_LOGIN" ]; then
  unset VK_LOGIN
  [ -r /etc/profile ] && . /etc/profile
  for _vk_f in ~/.bash_profile ~/.bash_login ~/.profile; do
    if [ -r "$_vk_f" ]; then . "$_vk_f"; break; fi
  done
elif [ -r ~/.bashrc ]; then . ~/.bashrc
fi
_vk_osc() { builtin printf '\e]6977;%s;%s\a' "$1" "${2//[[:cntrl:]]/ }"; }
_vk_prompt() { local e=$?; _vk_osc p "$e"; _vk_osc d "$PWD"; return $e; }
_vk_pre() {
  local c; c=$(HISTTIMEFORMAT= builtin history 1)
  [[ $c =~ ^\ *[0-9]+\*?\ *(.*)$ ]] && c=${BASH_REMATCH[1]}
  _vk_osc c "$c"
}
_vk_debug() {
  if [ -n "$_vk_ready" ] && [ -z "$COMP_LINE" ]; then
    case $BASH_COMMAND in _vk_*) ;; *) _vk_ready=; _vk_osc c "$BASH_COMMAND";; esac
  fi
}
_vk_load() {
  local old=$READLINE_LINE c=
  READLINE_LINE=; READLINE_POINT=0
  [ -r "$_vk_dir/cmd" ] || return 0
  [ -n "$old" ] && builtin history -s "$old"
  # Burada $(...) kullanma: bash 5.2 bind -x içinde satırı yanlış çözüp komutun yalnız ilk sözcüğünü çalıştırıyor.
  IFS= read -r -d '' c < "$_vk_dir/cmd"
  READLINE_LINE=${c%$'\n'}; READLINE_POINT=${#READLINE_LINE}
  command rm -f "$_vk_dir/cmd"
}
vk() { local a; for a; do case $a in /*|http*://*) ;; *) a=$PWD/$a;; esac; _vk_osc o "$a"; done; }
PROMPT_COMMAND="_vk_prompt${PROMPT_COMMAND:+;$PROMPT_COMMAND}"
if (( BASH_VERSINFO[0] > 4 || (BASH_VERSINFO[0] == 4 && BASH_VERSINFO[1] >= 4) )); then
  PS0='$(_vk_pre)'"$PS0"
elif [ -z "$(trap -p DEBUG)" ]; then
  PROMPT_COMMAND="$PROMPT_COMMAND;_vk_ready=1"
  trap _vk_debug DEBUG
fi
if (( BASH_VERSINFO[0] >= 4 )); then
  for _vk_m in emacs vi-insert vi-command; do
    bind -m $_vk_m -x '"\C-x\C-v1": _vk_load'
    bind -m $_vk_m '"\C-x\C-v2": accept-line'
    bind -m $_vk_m '"\e[9977~": "\C-x\C-v1\C-x\C-v2"'
  done
  _vk_osc s bash:1
else
  # macOS'un bash 3.2'si READLINE_LINE bilmez; komut doğrudan yazılır.
  _vk_osc s bash:0
fi
