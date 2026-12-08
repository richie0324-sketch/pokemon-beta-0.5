
import { GameState, PeerMessage, Pokemon, Difficulty, Trainer } from '../../types';
import { useGameStore } from '../../store/useGameStore';
import { usePlayerStore } from '../../store/usePlayerStore';
import { MpResult, useBattleStore } from '../../store/useBattleStore';
import { peerService } from '../peerService';
import { audioService } from '../audioService';
import { showToast } from '../../store/useToastStore';
import { POKEDEX_REGISTRY } from '../../data/pokedexData';

// #4 FIX: Track all pending timeouts so they can be cancelled on disconnect/unmount
const pendingTimers: number[] = [];
const scheduleTimeout = (fn: () => void, delay: number): number => {
    const id = window.setTimeout(() => {
        const idx = pendingTimers.indexOf(id);
        if (idx !== -1) pendingTimers.splice(idx, 1);
        fn();
    }, delay);
    pendingTimers.push(id);
    return id;
};
const clearAllPendingTimers = () => {
    while (pendingTimers.length > 0) {
        clearTimeout(pendingTimers.pop()!);
    }
};

// #5 FIX: Trade execution lock to prevent double-execution race condition
let tradeExecutionLock = false;

// How long a player has to answer on their turn before it counts as a miss
const TURN_LIMIT_MS = 60000;
let turnTimerId: number | null = null;

// The single-player battle that was in progress when the link battle started.
// A link battle borrows the battle screen, so this is put back afterwards.
interface SoloBattleSnapshot {
    enemyPokemon: Pokemon | null;
    isTrainerBattle: boolean;
    currentTrainer: Trainer | null;
    enemyTeam: Pokemon[];
    enemyTeamIndex: number;
    battleTimer: number | null;
    turnCount: number;
    battleModifiers: { atk: number; def: number };
    questionSeed: number;
    playerPokemonId: string | null;
    playerHp: number;
}
let soloSnapshot: SoloBattleSnapshot | null = null;

// Questions answered by this player in the current link battle
let battleStats = { answered: 0, correct: 0 };

// The challenger's active Pokemon, kept until the challenge is answered
let pendingChallengerActive: Pokemon | null = null;

// Where the link menu's BACK button returns to (the screen link play was opened from)
let menuReturnState: GameState = GameState.MENU_MAIN;

const clearTurnTimer = () => {
    if (turnTimerId !== null) {
        clearTimeout(turnTimerId);
        turnTimerId = null;
    }
};

// One move per turn: stops a late answer and the turn timer both sending a move
let moveSentThisTurn = false;

const startTurnTimer = () => {
    clearTurnTimer();
    moveSentThisTurn = false;
    turnTimerId = window.setTimeout(() => {
        turnTimerId = null;
        const { isMultiplayer, isMyTurn } = useBattleStore.getState();
        if (isMultiplayer && isMyTurn) {
            showToast("Time's up! Turn missed.", "warning");
            multiplayer.sendMiss(true);
        }
    }, TURN_LIMIT_MS);
};

const atFullHp = (p: Pokemon): Pokemon => ({ ...p, currHp: p.maxHp });

export const multiplayer = {
    // 1. Handle Incoming Messages
    handleIncomingMessage: (msg: PeerMessage, senderId: string) => {
        const battleStore = useBattleStore.getState();
        const { setPeerOpponent, setIsMyTurn, setBattleMessage, setAttackAnim, setDamageAnim, peerOpponent, isMultiplayer, setPeerTradeOffer, setIsPeerTradeConfirmed, setIsTradeConfirmed, isTradeConfirmed, tradeOffer, peerTradeOffer, resetTradeState, setMpTurnNumber, setEnemyPokemon } = battleStore;
        const { setGameState } = useGameStore.getState();
        const { setPlayerPokemon } = usePlayerStore.getState();
        const payload = msg.payload || {};

        switch (msg.type) {
            case 'SYNC_TEAM':
                if (!Array.isArray(payload.team)) return;
                setPeerOpponent({
                    id: senderId,
                    name: payload.name || 'Trainer',
                    team: payload.team,
                    avatar: payload.avatar,
                    money: payload.money || 0,
                    badges: payload.badges || []
                });
                // Only announce the first sync; later ones just refresh the team after a trade
                if (!peerOpponent || peerOpponent.id !== senderId) {
                    showToast(`${payload.name || 'Trainer'} connected!`, "success");
                }
                break;

            case 'CHALLENGE_REQUEST':
                // The accept/decline prompt is shown by the link menu
                pendingChallengerActive = payload.active || null;
                break;

            case 'CHALLENGE_RESPONSE':
                if (payload.accepted) {
                    showToast("Challenge Accepted!", "success");
                    if (payload.seed) {
                        const isFirst = payload.firstPlayerId === peerService.myId;
                        multiplayer.startBattleLocal(payload.seed, isFirst, payload.difficulty, payload.active);
                    }
                } else {
                    showToast("Challenge Declined.", "error");
                }
                break;

            case 'BATTLE_INIT': {
                // Fallback / legacy handler if used
                const { seed, firstPlayerId } = payload;
                const isMine = firstPlayerId === peerService.myId;
                multiplayer.startBattleLocal(seed, isMine);
                break;
            }

            case 'BATTLE_MOVE': {
                if (!isMultiplayer) return;

                // #1 FIX: Read fresh turn number at point of check
                const currentTurn = useBattleStore.getState().mpTurnNumber;

                // RACE CONDITION CHECK: Ignore old turn moves
                if (payload.turnNumber !== currentTurn) {
                    console.warn(`Ignoring out-of-sync move. Local: ${currentTurn}, Remote: ${payload.turnNumber}`);
                    return;
                }

                if (payload.type === 'ATTACK') {
                    // Raw damage from opponent (based on their Atk vs our Base Def)
                    const rawDamage = Math.max(0, Number(payload.damage) || 0);
                    setBattleMessage(`${peerOpponent?.name} attacked!`);

                    setAttackAnim('enemy');
                    scheduleTimeout(() => setDamageAnim('player'), 200);
                    audioService.playSfx('attack');

                    scheduleTimeout(() => {
                        // #13 FIX: Re-read playerPokemon from fresh state inside timeout
                        const freshPlayer = usePlayerStore.getState().playerPokemon;
                        setAttackAnim('none'); setDamageAnim('none');
                        if (freshPlayer) {
                            // FAIRNESS: Apply LOCAL Defense Buffs to incoming damage
                            const defMod = useBattleStore.getState().battleModifiers.def || 1.0;
                            const actualDamage = Math.max(1, Math.floor(rawDamage / defMod));

                            const newHp = Math.max(0, freshPlayer.currHp - actualDamage);
                            setPlayerPokemon({ ...freshPlayer, currHp: newHp });
                            audioService.playSfx('damage');

                            if (newHp <= 0) {
                                // Tell the winner, then end the battle on this side too
                                peerService.send({ type: 'BATTLE_END', payload: { reason: 'FAINTED' } });
                                setBattleMessage(`${freshPlayer.name} fainted!`);
                                scheduleTimeout(() => multiplayer.finishBattle('LOSE'), 1200);
                            }
                        }
                    }, 500);

                } else if (payload.type === 'MISS') {
                    setBattleMessage(`${peerOpponent?.name} missed!`);
                    audioService.playSfx('incorrect');
                }
                break;
            }

            case 'TURN_END': {
                if (!isMultiplayer) return;
                // #1 FIX: Use fresh turn number for the comparison
                const localTurn = useBattleStore.getState().mpTurnNumber;
                if (payload.turnNumber === localTurn) {

                    // #16 FIX: Clamp HP to valid range before applying
                    const enemy = useBattleStore.getState().enemyPokemon;
                    if (typeof payload.hp === 'number' && enemy) {
                        const clampedHp = Math.max(0, Math.min(enemy.maxHp, payload.hp));
                        setEnemyPokemon({ ...enemy, currHp: clampedHp });
                    }

                    // Our own Pokemon fainted this turn: the battle is already ending
                    const me = usePlayerStore.getState().playerPokemon;
                    if (me && me.currHp <= 0) return;

                    // Advance turn only if matching
                    setMpTurnNumber(localTurn + 1);
                    setIsMyTurn(true);
                    setBattleMessage("Your Turn!");
                    scheduleTimeout(() => setBattleMessage(null), 1500);
                    startTurnTimer();
                }
                break;
            }

            case 'BATTLE_END':
                if (!isMultiplayer) return;
                multiplayer.finishBattle(payload.reason === 'FORFEIT' ? 'WIN_FORFEIT' : 'WIN');
                break;

            case 'TRADE_REQUEST':
                // The accept/decline prompt is shown by the link menu
                break;

            case 'TRADE_RESPONSE':
                if (payload.accepted) {
                    resetTradeState();
                    setGameState(GameState.MULTIPLAYER_TRADE);
                    audioService.playSfx('correct');
                } else {
                    showToast("Trade declined.", "error");
                }
                break;

            case 'TRADE_OFFER':
                if (!payload.pokemon) return;
                setPeerTradeOffer(payload.pokemon);
                setIsPeerTradeConfirmed(false);
                // The offer changed, so anything we agreed to no longer applies
                if (isTradeConfirmed) {
                    setIsTradeConfirmed(false);
                    showToast("Partner changed their offer. Check it and confirm again.", "warning");
                }
                break;

            case 'TRADE_CONFIRM':
                // Only accept a confirmation for the offer we are actually looking at
                if (!payload.offer || !peerTradeOffer || payload.offer.id !== peerTradeOffer.id) return;
                setIsPeerTradeConfirmed(true);
                // #5 FIX: Only execute if not already locked (prevents double-execution)
                if (isTradeConfirmed && tradeOffer && !tradeExecutionLock) {
                    multiplayer.executeTrade(tradeOffer, peerTradeOffer);
                }
                break;

            case 'TRADE_CANCEL':
                if (useGameStore.getState().gameState !== GameState.MULTIPLAYER_TRADE) return;
                setGameState(GameState.MENU_MULTIPLAYER);
                resetTradeState();
                showToast("Partner cancelled trade.", "info");
                break;
        }
    },

    // 2. Actions
    sendChallenge: () => {
        const active = usePlayerStore.getState().playerPokemon;
        peerService.send({ type: 'CHALLENGE_REQUEST', payload: { active } });
    },

    acceptChallenge: (myId: string, opponentId: string) => {
        const firstPlayerId = myId > opponentId ? myId : opponentId;
        const seed = Math.random() || 0.5;

        // Pick a shared difficulty to ensure fairness
        const diffs: Difficulty[] = ['Easy', 'Medium', 'Hard', 'Challenge'];
        const sharedDiff = diffs[Math.floor(Math.random() * diffs.length)];

        const sent = peerService.send({
            type: 'CHALLENGE_RESPONSE',
            payload: { accepted: true, seed, firstPlayerId, difficulty: sharedDiff, active: usePlayerStore.getState().playerPokemon }
        });
        if (!sent) {
            showToast("The other player is no longer connected.", "error");
            return;
        }

        multiplayer.startBattleLocal(seed, firstPlayerId === myId, sharedDiff, pendingChallengerActive);
    },

    startBattleLocal: (seed: number, isMyTurn: boolean, difficulty?: Difficulty, opponentActive?: Pokemon | null) => {
        const battle = useBattleStore.getState();
        const { peerOpponent, setSharedDifficulty } = battle;
        const player = usePlayerStore.getState().playerPokemon;

        // Fight the Pokemon the opponent actually has out; older clients only send the team
        const enemyBase = opponentActive || peerOpponent?.team?.[0];
        if (!peerOpponent || !enemyBase) {
            showToast("Error: Opponent data missing!", "error");
            return;
        }
        if (!player) {
            showToast("You need a Pokemon to battle. Start or load a game first.", "error");
            return;
        }
        if (battle.isMultiplayer) return; // already in a link battle

        // #4 FIX: Clear any leftover timers from a previous battle
        clearAllPendingTimers();
        clearTurnTimer();
        tradeExecutionLock = false;
        pendingChallengerActive = null;
        battleStats = { answered: 0, correct: 0 };

        // Remember the single-player battle and HP so the link battle leaves no mark on the save
        soloSnapshot = {
            enemyPokemon: battle.enemyPokemon,
            isTrainerBattle: battle.isTrainerBattle,
            currentTrainer: battle.currentTrainer,
            enemyTeam: battle.enemyTeam,
            enemyTeamIndex: battle.enemyTeamIndex,
            battleTimer: battle.battleTimer,
            turnCount: battle.turnCount,
            battleModifiers: battle.battleModifiers,
            questionSeed: battle.questionSeed,
            playerPokemonId: player.id,
            playerHp: player.currHp,
        };

        // Both sides start at full health so the battle is decided by the maths
        usePlayerStore.getState().setPlayerPokemon(atFullHp(player));
        const enemy = atFullHp(enemyBase);

        setSharedDifficulty(difficulty || null);

        useBattleStore.setState({
            isMultiplayer: true,
            isTrainerBattle: false,
            currentTrainer: null,
            battleTimer: null,
            battleModifiers: { atk: 1.0, def: 1.0 },
            enemyTeam: [enemy],
            enemyTeamIndex: 0,
            enemyPokemon: enemy,
            questionSeed: seed,
            isMyTurn: isMyTurn,
            mpTurnNumber: 1,
            mpResult: null,
            attackAnim: 'none',
            damageAnim: 'none',
            catchAnim: 'none',
            battleMessage: isMyTurn ? "Your Turn!" : `${peerOpponent.name}'s Turn!`
        });

        moveSentThisTurn = false;
        if (isMyTurn) {
            scheduleTimeout(() => useBattleStore.getState().setBattleMessage(null), 1500);
            startTurnTimer();
        }

        useGameStore.getState().setGameState(GameState.MULTIPLAYER_BATTLE);
        audioService.playBgm('battle');
    },

    /** Ends the link battle on this side, restores the single-player state and returns to the link menu. */
    finishBattle: (outcome: MpResult['outcome']) => {
        const battle = useBattleStore.getState();
        if (!battle.isMultiplayer) return;

        clearAllPendingTimers();
        clearTurnTimer();

        const result: MpResult = {
            outcome,
            opponentName: battle.peerOpponent?.name || 'Opponent',
            answered: battleStats.answered,
            correct: battleStats.correct,
        };

        // Put back the Pokemon's real HP
        const snapshot = soloSnapshot;
        soloSnapshot = null;
        const player = usePlayerStore.getState().playerPokemon;
        if (snapshot && player && player.id === snapshot.playerPokemonId) {
            usePlayerStore.getState().setPlayerPokemon({ ...player, currHp: Math.min(player.maxHp, snapshot.playerHp) });
        }

        battle.endBattle();
        useBattleStore.setState({
            // Put back the single-player battle that was paused, if there was one
            enemyPokemon: snapshot?.enemyPokemon ?? null,
            isTrainerBattle: snapshot?.isTrainerBattle ?? false,
            currentTrainer: snapshot?.currentTrainer ?? null,
            enemyTeam: snapshot?.enemyTeam ?? [],
            enemyTeamIndex: snapshot?.enemyTeamIndex ?? 0,
            battleTimer: snapshot?.battleTimer ?? null,
            turnCount: snapshot?.turnCount ?? 1,
            battleModifiers: snapshot?.battleModifiers ?? { atk: 1.0, def: 1.0 },
            questionSeed: snapshot?.questionSeed ?? Math.random(),
            isMyTurn: true,
            attackAnim: 'none',
            damageAnim: 'none',
            catchAnim: 'none',
            battleMessage: null,
            mpResult: result,
        });

        audioService.playSfx(outcome === 'WIN' || outcome === 'WIN_FORFEIT' ? 'correct' : 'incorrect');
        useGameStore.getState().setGameState(GameState.MENU_MULTIPLAYER);
    },

    /** Leaves a link battle early. The other player is told and wins. */
    forfeit: () => {
        if (!useBattleStore.getState().isMultiplayer) return;
        peerService.send({ type: 'BATTLE_END', payload: { reason: 'FORFEIT' } });
        multiplayer.finishBattle('LOSE_FORFEIT');
    },

    /** The link to the other player dropped. */
    handleDisconnect: () => {
        const { isMultiplayer, resetTradeState, setPeerOpponent } = useBattleStore.getState();
        const { gameState, setGameState } = useGameStore.getState();

        if (isMultiplayer) {
            multiplayer.finishBattle('DISCONNECTED');
        } else if (gameState === GameState.MULTIPLAYER_TRADE) {
            resetTradeState();
            tradeExecutionLock = false;
            showToast("Partner disconnected. Trade cancelled.", "warning");
            setGameState(GameState.MENU_MULTIPLAYER);
        } else if (gameState === GameState.MENU_MULTIPLAYER) {
            showToast("The other player disconnected.", "info");
        }
        pendingChallengerActive = null;
        setPeerOpponent(null);
    },

    sendAttack: (damage: number) => {
        // #13 FIX: Capture snapshot of current state at call time
        const { mpTurnNumber, setBattleMessage, setAttackAnim, isMultiplayer, isMyTurn } = useBattleStore.getState();
        if (!isMultiplayer || !isMyTurn || moveSentThisTurn) return;
        const enemySnapshot = useBattleStore.getState().enemyPokemon;

        clearTurnTimer();
        battleStats.answered++;
        battleStats.correct++;
        moveSentThisTurn = true;

        // 1. Show local animation first
        setBattleMessage("You attacked!");
        setAttackAnim('player');
        audioService.playSfx('attack');

        // Immediate visual update for the attacker (estimation)
        if (enemySnapshot) {
            const newEnemyHp = Math.max(0, enemySnapshot.currHp - damage);
            useBattleStore.getState().setEnemyPokemon({ ...enemySnapshot, currHp: newEnemyHp });
        }

        // 2. Send Data
        peerService.send({
            type: 'BATTLE_MOVE',
            payload: { type: 'ATTACK', damage, turnNumber: mpTurnNumber }
        });

        // 3. End Turn after delay
        scheduleTimeout(() => {
            useBattleStore.getState().setAttackAnim('none');
            useBattleStore.getState().setBattleMessage(null);
            multiplayer.endTurn();
        }, 1500);
    },

    /** timedOut = the turn limit ran out, so no answer was given and it is not counted as one. */
    sendMiss: (timedOut: boolean = false) => {
        const { mpTurnNumber, setBattleMessage, isMultiplayer, isMyTurn } = useBattleStore.getState();
        if (!isMultiplayer || !isMyTurn || moveSentThisTurn) return;

        clearTurnTimer();
        if (!timedOut) battleStats.answered++;
        moveSentThisTurn = true;

        setBattleMessage(timedOut ? "Out of time!" : "You missed!");
        audioService.playSfx('incorrect');

        peerService.send({
            type: 'BATTLE_MOVE',
            payload: { type: 'MISS', turnNumber: mpTurnNumber }
        });

        scheduleTimeout(() => {
            useBattleStore.getState().setBattleMessage(null);
            multiplayer.endTurn();
        }, 1500);
    },

    endTurn: () => {
        if (!useBattleStore.getState().isMultiplayer) return;
        // #1 FIX: Read fresh turn number at call time
        const mpTurnNumber = useBattleStore.getState().mpTurnNumber;
        const { playerPokemon } = usePlayerStore.getState();

        useBattleStore.getState().setIsMyTurn(false);
        useBattleStore.getState().setBattleMessage("Opponent's Turn...");

        // Send current HP for sync
        peerService.send({
            type: 'TURN_END',
            payload: {
                turnNumber: mpTurnNumber,
                hp: playerPokemon?.currHp
            }
        });
        // Increment local turn count
        useBattleStore.getState().setMpTurnNumber(mpTurnNumber + 1);
    },

    // Trade Logic
    sendTradeRequest: () => {
        peerService.send({ type: 'TRADE_REQUEST', payload: {} });
    },

    acceptTradeRequest: () => {
        const { resetTradeState } = useBattleStore.getState();
        const sent = peerService.send({ type: 'TRADE_RESPONSE', payload: { accepted: true } });
        if (!sent) {
            showToast("The other player is no longer connected.", "error");
            return;
        }
        resetTradeState();
        tradeExecutionLock = false;
        useGameStore.getState().setGameState(GameState.MULTIPLAYER_TRADE);
    },

    sendTradeOffer: (pokemon: Pokemon) => {
        const { setTradeOffer, setIsTradeConfirmed, setIsPeerTradeConfirmed } = useBattleStore.getState();
        setTradeOffer(pokemon);
        // Changing our offer cancels both confirmations, here and on the partner's screen
        setIsTradeConfirmed(false);
        setIsPeerTradeConfirmed(false);
        peerService.send({ type: 'TRADE_OFFER', payload: { pokemon } });
    },

    confirmTrade: () => {
        const { setIsTradeConfirmed, tradeOffer, isPeerTradeConfirmed, peerTradeOffer } = useBattleStore.getState();
        if (!tradeOffer || !peerTradeOffer) return;
        setIsTradeConfirmed(true);
        peerService.send({ type: 'TRADE_CONFIRM', payload: { offer: tradeOffer } });

        // #5 FIX: Use lock to prevent double-execution
        if (isPeerTradeConfirmed && !tradeExecutionLock) {
            multiplayer.executeTrade(tradeOffer, peerTradeOffer);
        }
    },

    cancelTrade: () => {
        const { resetTradeState } = useBattleStore.getState();
        peerService.send({ type: 'TRADE_CANCEL', payload: {} });
        resetTradeState();
        tradeExecutionLock = false;
        useGameStore.getState().setGameState(GameState.MENU_MULTIPLAYER);
    },

    executeTrade: (myMon: Pokemon, theirMon: Pokemon) => {
        // #5 FIX: Acquire lock to prevent double-execution
        if (tradeExecutionLock) return;
        tradeExecutionLock = true;

        const { tradePokemon, caughtPokemon } = usePlayerStore.getState();
        const { resetTradeState } = useBattleStore.getState();
        const { setGameState, queueEvolutions } = useGameStore.getState();

        // #9 FIX: Validate that myMon still exists in the party before trading
        const myMonInParty = caughtPokemon.find(p => p.id === myMon.id);
        if (!myMonInParty) {
            showToast("Trade failed: Pokemon no longer in party.", "error");
            resetTradeState();
            tradeExecutionLock = false;
            return;
        }

        tradePokemon(myMon.id, theirMon);
        audioService.playSfx('catch');
        showToast(`Trade Complete! Received ${theirMon.name}! Save your game to keep it.`, "success", 5000);

        const entry = POKEDEX_REGISTRY.find(p => p.speciesId === theirMon.speciesId);
        if (entry && entry.evolvesTo && entry.evolutionReq?.method === 'trade') {
            const nextEntry = POKEDEX_REGISTRY.find(e => e.speciesId === entry.evolvesTo);
            if (nextEntry) {
                queueEvolutions([{ pokemon: theirMon, target: nextEntry }]);
            }
        }

        resetTradeState();
        tradeExecutionLock = false;
        setGameState(GameState.MENU_MULTIPLAYER);
    },

    // Where the link menu's BACK button goes
    setMenuReturnState: (state: GameState) => { menuReturnState = state; },
    getMenuReturnState: (): GameState => menuReturnState,

    // Cleanup: call when leaving multiplayer entirely
    cleanup: () => {
        clearAllPendingTimers();
        clearTurnTimer();
        tradeExecutionLock = false;
        pendingChallengerActive = null;
    }
};

// One listener for the whole app: a dropped link must end a battle or trade wherever the player is
peerService.addDisconnectListener(() => multiplayer.handleDisconnect());
