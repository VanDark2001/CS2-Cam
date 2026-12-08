"use strict";
{
    const config = __CONFIG__;
    const id = 'csdemo-open-demo';
    let state = 'connecting', frames = 0, target = null, lastLock = -Infinity, connection = null;
    const deadline = Date.now() + 100000;
    const entity = handle => handle != null && mirv.isHandleValid(handle)
        ? mirv.getEntityFromIndex(mirv.getHandleEntryIndex(handle)) : null;
    function finish(playerFound) {
        mirv.exec('demo_pause');
        const result = {type: 'ready', tick: mirv.getDemoTick(), playerFound};
        mirv.message(`CSDEMO_OPEN_READY ${JSON.stringify(result)}\n`);
        connection.out.send(JSON.stringify(result)).catch(() => {});
        state = 'done';
    }
    mirv.events.clientFrameStageNotify.on(id, event => {
        if (event.isBefore || event.curStage !== 12 || state === 'done' || state === 'connecting') return;
        if (Date.now() > deadline) {
            mirv.exec('demo_pause');
            mirv.message('CSDEMO_OPEN_ERROR Demo loading or seeking timed out\n');
            connection.out.send(JSON.stringify({type:'error',reason:'Demo loading or seeking timed out'})).catch(() => {});
            state = 'done'; return;
        }
        const tick = mirv.getDemoTick();
        if (!mirv.isPlayingDemo() || tick === undefined) return;
        if (state === 'loading') {
            if (++frames < 120 || tick <= 0) return;
            mirv.exec(`demo_pause; demo_gototick ${config.tick}`);
            frames = 0; state = 'seeking'; return;
        }
        if (Math.abs(tick - config.tick) > 1) return;
        // Wait for the paused frame/entity state to settle after a seek.
        if (++frames < 20) return;
        if (!config.steamid) { finish(false); return; }
        if (target === null) {
            for (let i = 1; i <= 64; i++) {
                const controller = mirv.getEntityFromIndex(i);
                if (controller?.isPlayerController() && String(controller.getSteamId()) === config.steamid) { target = i; break; }
            }
            // The requested player may have disconnected by this moment.
            if (target === null) { finish(false); return; }
        }
        const local = mirv.getEntityFromSplitScreenPlayer(0);
        const handle = local?.getPlayerPawnHandle();
        const pawn = entity(handle);
        const observed = pawn?.getObserverTargetHandle();
        const viewed = entity(observed);
        const controllerHandle = viewed?.getPlayerControllerHandle();
        const controller = entity(controllerHandle);
        if (controller && String(controller.getSteamId()) === config.steamid && pawn.getObserverMode() === 2) { finish(true); return; }
        const selected = mirv.getEntityFromIndex(target);
        const selectedPawn = selected && entity(selected.getPlayerPawnHandle());
        // Dead players cannot be observed in-eye; preserve the exact tick.
        if (!selectedPawn || selectedPawn.getHealth() <= 0) { finish(false); return; }
        if (Date.now() - lastLock > 250) {
            mirv.exec(`spec_autodirector 0; spec_player ${target}; spec_mode 2`);
            lastLock = Date.now();
        }
    });
    mirv.connect_async(config.monitor_url).then(ws => {
        connection = ws; state = 'loading';
        (async () => { while (await ws.in.next() !== null) {} })().catch(() => {});
        mirv.exec(`spec_autodirector 0; playdemo "${config.demo_path}"`);
    }).catch(error => mirv.message(`CSDEMO_OPEN_ERROR ${error}\n`));
}
