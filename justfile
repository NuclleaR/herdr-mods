# Developing the mods: `hm dev ~/dev/herdr-mods` first (README, Developing).

# Show the changed mods in Herdr (hm apply loads them again), and any errors
reload:
    hm apply
    herdr-app status

# Rebuild nr-tabs, nr-files and nr-layout (after a mod-info.json or patches/ change), then reload
rebuild:
    hm rebuild
    just reload

# Unit tests of every mod
test:
    node --test mods/*/*.test.mjs

# Load one mod once and report what's wrong: just check nr-timeline
check mod:
    herdr-app check ~/.config/herdr-app/mods/{{mod}}
