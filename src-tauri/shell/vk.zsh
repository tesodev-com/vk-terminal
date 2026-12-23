_vk_osc() { builtin printf '\e]6977;%s;%s\a' "$1" "${2//[[:cntrl:]]/ }" }
_vk_precmd() {
  local e=$?
  if [[ -z $_vk_init ]]; then
    typeset -g _vk_init=1
    zle -N _vk_run
    local m; for m in emacs viins vicmd; do bindkey -M $m '^[[9977~' _vk_run; done
    _vk_osc s zsh:1
  fi
  _vk_osc p $e
  _vk_osc d "$PWD"
}
_vk_preexec() { _vk_osc c "$1" }
# Arayüzden gelen komut. Yarım yazılmış satır push-line ile saklanır, sonra geri gelir.
_vk_run() {
  [[ -r $_vk_dir/cmd ]] || return 0
  local c="$(<$_vk_dir/cmd)"
  command rm -f $_vk_dir/cmd
  zle push-line
  BUFFER=$c
  zle accept-line
}
vk() { local a; for a; do [[ $a == /* || $a == http*://* ]] || a=$PWD/$a; _vk_osc o "$a"; done }
typeset -ga precmd_functions preexec_functions
precmd_functions=(_vk_precmd $precmd_functions)
preexec_functions+=(_vk_preexec)
