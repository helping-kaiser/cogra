# Installed as /etc/profile.d/cogra-history.sh (deployment.md "Logs"). How
# many of the commands typed on the host a shell keeps, in memory and in
# its history file. The distribution sets the first and bash takes the
# second from it; the privacy policy states the figure, so it is set here.
# shellcheck shell=sh disable=SC2034
HISTSIZE=1000
HISTFILESIZE=1000
