set -g _vk_dir $VK_DIR
set -e VK_DIR
function _vk_osc
    printf '\e]6977;%s;%s\a' $argv[1] (string replace -ra '[[:cntrl:]]' ' ' -- "$argv[2]")
end
function _vk_prompt --on-event fish_prompt
    set -l e $status
    _vk_osc p $e
    _vk_osc d "$PWD"
    if set -q _vk_saved
        commandline -r -- $_vk_saved
        set -e _vk_saved
    end
end
function _vk_preexec --on-event fish_preexec
    _vk_osc c "$argv[1]"
end
function _vk_run
    test -r $_vk_dir/cmd; or return
    set -l old (commandline | string collect)
    test -n "$old"; and set -g _vk_saved $old
    commandline -r -- (cat $_vk_dir/cmd | string collect)
    command rm -f $_vk_dir/cmd
    commandline -f execute
end
function vk
    for a in $argv
        string match -qr '^(/|https?://)' -- $a; or set a $PWD/$a
        _vk_osc o "$a"
    end
end
for m in default insert
    bind -M $m \e\[9977~ _vk_run
end
_vk_osc s fish:1
