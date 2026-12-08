
import { Peer, DataConnection } from "peerjs";
import { PeerMessage } from '../types';

export type PeerStatus = 'DISCONNECTED' | 'CONNECTING' | 'CONNECTED' | 'ERROR';
export type { PeerMessage };

const HEARTBEAT_MS = 2000;
const HEARTBEAT_TIMEOUT_MS = 10000;
const DIAL_TIMEOUT_MS = 15000;

// Plain-language messages for the PeerJS error types students are likely to hit
const friendlyError = (type: string): string => {
    switch (type) {
        case 'peer-unavailable': return 'No player found with that ID. Check the ID and try again.';
        case 'network':
        case 'server-error':
        case 'socket-error':
        case 'socket-closed': return 'Cannot reach the link server. Check the internet connection.';
        case 'browser-incompatible': return 'This browser does not support link play.';
        default: return 'Connection error: ' + type;
    }
};

class PeerService {
    private peer: Peer | null = null;
    private conn: DataConnection | null = null;
    public myId: string = '';
    private heartbeatInterval: number | null = null;
    private lastHeartbeat: number = 0;
    private dialTimer: number | null = null;
    private closingLocally = false;

    // Callbacks (owned by whichever screen called init last)
    private onId: ((id: string) => void) | null = null;
    private onStatusChange: ((status: PeerStatus, msg?: string) => void) | null = null;
    private onDataReceived: ((data: PeerMessage, peerId: string) => void) | null = null;

    // Fired when the link to the other player drops for any reason other than our own disconnect()
    private disconnectListeners = new Set<() => void>();

    constructor() {
        // Closing or leaving the page ends the link at once, so the other player
        // is told straight away instead of after the heartbeat times out
        if (typeof window !== 'undefined') {
            window.addEventListener('pagehide', () => {
                if (this.conn && this.conn.open) this.conn.close();
            });
        }
    }

    addDisconnectListener(fn: () => void) {
        this.disconnectListeners.add(fn);
    }

    /**
     * Binds the screen's callbacks. Safe to call again: an existing peer and its open
     * connection are kept, so returning to the link menu after a battle or trade does
     * not drop the other player or change this player's ID.
     */
    init(onId: (id: string) => void, onStatus: (s: PeerStatus, m?: string) => void, onData: (d: PeerMessage, pid: string) => void) {
        this.onId = onId;
        this.onStatusChange = onStatus;
        this.onDataReceived = onData;

        if (this.peer && !this.peer.destroyed) {
            if (this.peer.disconnected) this.peer.reconnect();
            if (this.myId) onId(this.myId);
            if (this.isConnected()) onStatus('CONNECTED', 'Connected');
            else if (this.myId) onStatus('DISCONNECTED', 'Ready');
            else onStatus('CONNECTING', 'Connecting to Server...');
            return;
        }

        this.stopHeartbeat();
        this.myId = '';
        this.conn = null;
        this.closingLocally = false;

        const peer = new Peer();
        this.peer = peer;

        this.onStatusChange('CONNECTING', 'Connecting to Server...');

        peer.on('open', (id) => {
            this.myId = id;
            this.onId?.(id);
            if (!this.isConnected()) this.onStatusChange?.('DISCONNECTED', 'Ready');
        });

        peer.on('connection', (connection) => {
            // Already linked to someone: turn the newcomer away instead of replacing the link
            if (this.conn && this.conn.open) {
                connection.on('open', () => connection.close());
                return;
            }
            this.handleConnection(connection);
        });

        // Lost the signalling server (not the other player): reconnect so our ID stays valid
        peer.on('disconnected', () => {
            if (this.peer === peer && !peer.destroyed) peer.reconnect();
        });

        peer.on('error', (err) => {
            console.error("Peer Error", err);
            this.clearDialTimer();
            // While a link is open, signalling errors do not affect play
            if (this.isConnected()) return;
            this.onStatusChange?.('ERROR', friendlyError(err.type));
        });
    }

    connectToPeer(hostId: string) {
        if (!this.peer || this.peer.destroyed) return;
        const target = hostId.trim();
        if (!target) return;
        if (target === this.myId) {
            this.onStatusChange?.('ERROR', 'That is your own ID. Enter your friend\'s ID.');
            return;
        }
        if (this.isConnected()) return;

        this.onStatusChange?.('CONNECTING', `Dialing...`);

        const conn = this.peer.connect(target, { reliable: true });
        this.handleConnection(conn);

        this.clearDialTimer();
        this.dialTimer = window.setTimeout(() => {
            this.dialTimer = null;
            if (this.conn === conn && !conn.open) {
                this.conn = null;
                conn.close();
                this.onStatusChange?.('ERROR', 'No answer. Check the ID and that your friend has the link screen open.');
            }
        }, DIAL_TIMEOUT_MS);
    }

    private clearDialTimer() {
        if (this.dialTimer !== null) {
            clearTimeout(this.dialTimer);
            this.dialTimer = null;
        }
    }

    private handleConnection(conn: DataConnection) {
        this.conn = conn;

        conn.on('open', () => {
            if (this.conn !== conn) return;
            this.clearDialTimer();
            this.onStatusChange?.('CONNECTED', `Connected`);
            this.startHeartbeat();
        });

        conn.on('data', (data) => {
            if (this.conn !== conn) return;
            const msg = data as PeerMessage;
            if (!msg || typeof msg.type !== 'string') return;
            if (msg.type === 'HEARTBEAT') {
                this.lastHeartbeat = Date.now();
                return;
            }
            if (this.onDataReceived) {
                this.onDataReceived(msg, conn.peer);
            }
        });

        conn.on('close', () => {
            // A stale or rejected connection closing must not tear down the current one
            if (this.conn !== conn) return;
            const wasOpen = this.heartbeatInterval !== null;
            this.conn = null;
            this.stopHeartbeat();
            this.onStatusChange?.('DISCONNECTED', 'Disconnected');
            if (wasOpen && !this.closingLocally) {
                this.disconnectListeners.forEach(fn => fn());
            }
        });

        conn.on('error', (err) => {
            console.error("Conn Error", err);
            if (this.conn !== conn) return;
            this.onStatusChange?.('ERROR', 'Connection failed.');
        });
    }

    private startHeartbeat() {
        this.stopHeartbeat();
        this.lastHeartbeat = Date.now();
        this.heartbeatInterval = window.setInterval(() => {
            if (this.conn && this.conn.open) {
                this.conn.send({ type: 'HEARTBEAT', payload: {} });

                // Check if peer is dead (no heartbeat for 10s)
                if (Date.now() - this.lastHeartbeat > HEARTBEAT_TIMEOUT_MS) {
                    console.warn("Peer heartbeat lost — closing connection");
                    this.conn.close();
                }
            }
        }, HEARTBEAT_MS);
    }

    private stopHeartbeat() {
        if (this.heartbeatInterval) {
            clearInterval(this.heartbeatInterval);
            this.heartbeatInterval = null;
        }
    }

    /** Returns false when there is no open link, so callers can react instead of waiting forever. */
    send(msg: PeerMessage): boolean {
        if (this.conn && this.conn.open) {
            this.conn.send(msg);
            return true;
        }
        console.warn("Cannot send, no connection open");
        return false;
    }

    /** Leaves link play entirely. Does not notify the disconnect listeners (this side chose to leave). */
    disconnect() {
        this.closingLocally = true;
        this.clearDialTimer();
        this.stopHeartbeat();
        if (this.conn) this.conn.close();
        if (this.peer) this.peer.destroy();
        this.peer = null;
        this.conn = null;
        this.myId = '';
        this.closingLocally = false;
    }

    isConnected(): boolean {
        return !!this.conn && this.conn.open;
    }
}

export const peerService = new PeerService();
