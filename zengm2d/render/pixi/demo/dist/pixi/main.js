/**
 * Demarrage de la demo PixiJS.
 * Charge la trajectoire produite par le moteur headless et anime la scene.
 */
import { Graphics } from "pixi.js";
import { Assets, Texture } from "pixi.js";
import { createEngine2D, buildFloor, buildPlayers, buildBall, tryLoadSprite,                      } from "./engine2d.js";
import { buildHud } from "./hud.js";
import { RecordedSource } from "./playback.js";
import { COURT } from "./courtTheme.js";

const canvas = document.getElementById("court")                     ;
const statusEl = document.getElementById("status");
const tickerEl = document.getElementById("fps");

const setStatus = (message        , warn = false) => {
	if (statusEl) {
		statusEl.textContent = message;
		statusEl.className = warn ? "status warn" : "status";
	}
};

                
	               
	            
	             
	                
	                                  
	                                         
	                  
	                 
	                     
  

const api          = { ready: false, fps: 0, tick: 0, maxTick: 0, setSpeed: () => {}, seekFraction: () => {}, pause: () => {}, play: () => {}, error: null };

const start = async () => {
	const response = await fetch("./trajectory.json");
	if (!response.ok) {
		throw new Error(`trajectoire indisponible (HTTP ${response.status})`);
	}
	const frames                    = await response.json();
	const source = new RecordedSource(frames);

	const engine = await createEngine2D({ canvas, width: canvas.clientWidth, height: canvas.clientHeight });
	buildFloor(engine.floorLayer, engine.scale);
	// Sprites riches (optionnels) : si les fichiers existent dans ./sprites/,
	// ils remplacent le rendu vectoriel ; sinon degrade gracieux (spec sprites).
	const [texHome, texAway, texBall] = await Promise.all([
		tryLoadSprite("player-home", "./sprites/player-home.png"),
		tryLoadSprite("player-away", "./sprites/player-away.png"),
		tryLoadSprite("ball", "./sprites/ball.png"),
	]).then(() => Promise.all([
		Assets.load("./sprites/player-home.png").catch(() => null),
		Assets.load("./sprites/player-away.png").catch(() => null),
		Assets.load("./sprites/ball.png").catch(() => null),
	]))                                                    ;
	const players = buildPlayers(
		engine.playersLayer,
		engine.shadowLayer,
		frames[0],
		engine.scale,
		{ home: texHome ?? undefined, away: texAway ?? undefined },
	);
	const ball = buildBall(engine.ballLayer, engine.shadowLayer, engine.scale);
	const hud = buildHud(engine.hudLayer, canvas.clientWidth);

	// Bordure du terrain (hors-monde) : encadrement sombre, comme la reference.
	const frame2 = new Graphics();
	frame2.rect(engine.offsetX - 3, engine.offsetY - 3, COURT.length * engine.scale + 6, COURT.width * engine.scale + 6)
		.stroke({ color: 0x000000, width: 3 });
	engine.world.addChildAt(frame2, 0);

	let tickCursor = 0;
	let speed = 4;
	let playing = true;

	api.setSpeed = (value) => { speed = Math.max(0.25, Math.min(16, value)); };
	api.seekFraction = (fraction) => { tickCursor = source.maxTick * Math.max(0, Math.min(1, fraction)); };
	api.pause = () => { playing = false; };
	api.play = () => { playing = true; };

	engine.app.ticker.maxFPS = 120;
	engine.app.ticker.add((ticker) => {
		const deltaSeconds = Math.min(0.25, ticker.deltaMS / 1000);
		if (playing) {
			tickCursor += deltaSeconds * speed * 60;
			if (tickCursor >= source.maxTick) {
				tickCursor = 0; // boucle la demo
			}
		}
		const frame = source.sample(tickCursor);
		if (!frame) {
			return;
		}
		for (const player of frame.players) {
			const sprite = players.byPid.get(player.pid);
			if (!sprite) {
				continue;
			}
			sprite.body.position.set(engine.toX(player.x), engine.toY(player.y));
			sprite.shadow.position.set(engine.toX(player.x), engine.toY(player.y) + engine.scale * 0.12);
			sprite.label.rotation = 0;
		}
		ball.sprite.position.set(engine.toX(frame.ball.x), engine.toY(frame.ball.y) - frame.ball.z * engine.scale * 0.85);
		ball.shadow.position.set(engine.toX(frame.ball.x), engine.toY(frame.ball.y));
		hud.update(frame);
		api.fps = Math.round(engine.app.ticker.FPS);
		api.tick = Math.round(tickCursor);
	});

	if (tickerEl) {
		setInterval(() => {
			tickerEl.textContent = `${api.fps} fps — tick ${api.tick}/${source.maxTick}`;
		}, 500);
	}
	api.maxTick = source.maxTick;
	api.ready = true;
	setStatus(`Moteur PixiJS demarre — ${frames.length} frames, ${frames[0].players.length} joueurs`);
};

start().catch((error) => {
	api.error = String(error?.message ?? error);
	setStatus(`Echec du demarrage : ${api.error}`, true);
});

window.zengm2dPixi = api;

                
	                  
		                     
	 
 


