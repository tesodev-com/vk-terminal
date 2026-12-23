d=/tmp/vkr-@TOKEN@
umask 077
s=${SHELL:-/bin/sh}
mkdir "$d" 2>/dev/null || exec "$s" -l
trap 'rm -rf "$d"' EXIT HUP TERM
cat > "$d/.zshenv" <<'VK_EOF'
@ZSHENV@
VK_EOF
cat > "$d/vk.zsh" <<'VK_EOF'
@ZSH@
VK_EOF
cat > "$d/vk.bash" <<'VK_EOF'
@BASH@
VK_EOF
cat > "$d/vk.fish" <<'VK_EOF'
@FISH@
VK_EOF
cat > "$d/vk.sh" <<'VK_EOF'
@SH@
VK_EOF
umask 022
export COLORTERM=truecolor
# ssh bağlanan bilgisayarın dil ayarını taşır; bu makinede yoksa UTF-8 olan birine geç
if command -v locale >/dev/null 2>&1 && [ "$(locale charmap 2>/dev/null)" != UTF-8 ]; then
  for l in C.UTF-8 en_US.UTF-8; do
    if [ "$(LC_ALL=$l locale charmap 2>/dev/null)" = UTF-8 ]; then unset LC_ALL; export LANG=$l LC_CTYPE=$l; break; fi
  done
fi
case ${s##*/} in
  zsh) if [ -n "${ZDOTDIR+x}" ]; then export VK_ZDOTDIR="$ZDOTDIR"; fi; VK_DIR=$d ZDOTDIR=$d "$s" -l ;;
  bash) VK_DIR=$d VK_LOGIN=1 "$s" --init-file "$d/vk.bash" -i ;;
  fish) VK_DIR=$d "$s" -l -C "source $d/vk.fish" ;;
  *) if [ -n "$ENV" ]; then export VK_ENV="$ENV"; fi; ENV=$d/vk.sh "$s" -l ;;
esac
