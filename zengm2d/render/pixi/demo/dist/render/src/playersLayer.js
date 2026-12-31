/** Joueurs 2D : avatars vus de dessus (torse oriente, tete, appuis) ou disques. */
import { roleVisual,                 } from "./avatar.js";
                                                                 
                                                      
import { toScreenX, toScreenY,                     } from "./geometry.js";
import { THEME, TAU } from "./theme.js";

                                                        

/** Position d'un point du corps, du repere du joueur (along = axe du cap) a l'ecran. */
const project = (
	sx        ,
	sy        ,
	cos        ,
	sin        ,
	along        ,
	perp        ,
)                   => [
	sx + cos * along - sin * perp,
	sy + sin * along + cos * perp,
];

export const drawPlayers = (
	ctx                   ,
	transform                ,
	frame                 ,
	styles                        ,
	options    
		                      
		                              
		   
		                                                                         
		                                                                           
		   
		                                
	 ,
)       => {
	const showNumbers = options?.showNumbers ?? true;
	const poses = options?.poses;
	const radius = Math.max(4, transform.scale * 0.5);
	const s = transform.scale;

	for (const player of frame.players) {
		const sx = toScreenX(transform, player.x);
		const sy = toScreenY(transform, player.y);
		const style = styles[player.team];
		const pose = poses?.get(player.pid);
		ctx.save();

		if (pose) {
			const cos = Math.cos(pose.heading);
			const sin = Math.sin(pose.heading);
			const rise = (pose.bob + pose.jump * 0.7) * radius;
			// Etirement du torse : le cap et l'effort, pas la monte — les appuis
			// restent poses au sol (sinon un joueur arrete glisserait).
			const stretch = 1 + 0.12 * pose.duty + 0.1 * pose.lean;
			const squeeze = 1 - 0.06 * pose.duty - 0.05 * Math.max(0, -pose.lean);
			const lift = 1 + rise / radius;

			// Ombre portee : allongee dans le sens du deplacement, elle se
			// dissocie quand le joueur monte (appui franchi).
			ctx.globalAlpha = 0.32 - 0.1 * pose.jump;
			ctx.beginPath();
			ctx.ellipse(
				sx,
				sy + radius * 0.45 + rise * 0.4,
				radius * 0.95 * (1 + 0.22 * pose.duty) * (1 - 0.15 * pose.jump),
				radius * 0.5 * (1 - 0.15 * pose.jump),
				pose.heading,
				0,
				TAU,
			);
			ctx.fillStyle = THEME.shadow;
			ctx.fill();
			ctx.globalAlpha = 1;

			// Jambes : hanche -> appui, en capsule sombre sous le maillot. Les
			// appuis oscillent le long de l'axe du cap (lecture de la foulee) ;
			// la hanche reste au centre du bassin.
			const footSpread = radius * (0.38 + 0.18 * pose.stance);
			ctx.strokeStyle = style.dark;
			ctx.lineWidth = Math.max(1, radius * 0.17);
			ctx.lineCap = "round";
			for (const [hipPerp, footAlong, footPerp] of [
				[-radius * 0.2, pose.footL * radius, -footSpread],
				[radius * 0.2, pose.footR * radius, footSpread],
			]         ) {
				const [hx, hy] = project(sx, sy, cos, sin, 0, hipPerp);
				const [fx, fy] = project(
					sx,
					sy,
					cos,
					sin,
					footAlong,
					footPerp,
				);
				ctx.beginPath();
				ctx.moveTo(hx, hy);
				ctx.lineTo(fx, fy);
				ctx.stroke();
			}

			// Appuis : ils oscillent le long de l'axe du cap, d'ou la lecture de la
			// foulee. Petits et proches : a l'echelle du parquet, des appuis epais
			// devoreraient le maillot. Leurs positions viennent de la distance
			// parcourue, pas du temps.
			ctx.fillStyle = style.dark;
			for (const [along, perp] of [
				[pose.footL * radius, -footSpread],
				[pose.footR * radius, footSpread],
			]         ) {
				const [fx, fy] = project(sx, sy, cos, sin, along, perp);
				ctx.beginPath();
				ctx.arc(fx, fy, radius * 0.2, 0, TAU);
				ctx.fill();
			}

			// Torse : ellipse orientee (l'angle se passe de ctx.rotate, l'interface
			// de contexte partagee ne l'expose pas). La monte du buste ne touche que
			// le torse, jamais les appuis.
			ctx.beginPath();
			ctx.ellipse(
				sx,
				sy,
				radius * 0.86 * stretch * lift,
				radius * 0.68 * squeeze * lift,
				pose.heading,
				0,
				TAU,
			);
			ctx.fillStyle = style.color;
			ctx.fill();
			ctx.lineWidth = Math.max(1, s * 0.04);
			ctx.strokeStyle = style.dark;
			ctx.stroke();

			// Bras : epaule -> main. Course = balancement a contre-sens des appuis,
			// porteur = main forte sur le ballon, tir = deux mains au-dessus de la
			// tete (le saut monte le buste), passe = deux bras tendus vers l'avant.
			ctx.strokeStyle = style.dark;
			ctx.fillStyle = style.dark;
			ctx.lineWidth = Math.max(1, radius * 0.17);
			for (const [hand, shoulderPerp] of [
				[pose.handL, -radius * 0.36],
				[pose.handR, radius * 0.36],
			]         ) {
				const [shx, shy] = project(
					sx,
					sy,
					cos,
					sin,
					radius * 0.18 * stretch,
					shoulderPerp * squeeze,
				);
				const [hx, hy] = project(
					sx,
					sy,
					cos,
					sin,
					hand.f * radius * stretch,
					hand.s * radius * squeeze,
				);
				ctx.beginPath();
				ctx.moveTo(shx, shy);
				ctx.lineTo(hx, hy);
				ctx.stroke();
				ctx.beginPath();
				ctx.arc(hx, hy, radius * 0.13, 0, TAU);
				ctx.fill();
			}

			// Tete decalee vers l'avant du cap : c'est ce qui rend l'orientation
			// lisible a petite echelle. Elle reste dans la couleur de l'equipe (le
			// maillot doit rester une surface pleine, pas un anneau).
			const headLift = 1 + 0.7 * pose.jump;
			const [hx, hy] = project(
				sx,
				sy,
				cos,
				sin,
				radius * 0.2 * stretch * headLift,
				0,
			);
			ctx.beginPath();
			ctx.arc(hx, hy, radius * 0.3 * headLift, 0, TAU);
			ctx.fillStyle = style.color;
			ctx.fill();
			ctx.lineWidth = Math.max(1, s * 0.025);
			ctx.strokeStyle = style.dark;
			ctx.stroke();
		} else {
			// Ombre au sol (marque la position reelle en metres)
			ctx.globalAlpha = 0.35;
			ctx.beginPath();
			ctx.ellipse(sx, sy, radius * 0.95, radius * 0.5, 0, 0, TAU);
			ctx.fillStyle = THEME.shadow;
			ctx.fill();
			ctx.globalAlpha = 1;

			// Corps
			ctx.beginPath();
			ctx.arc(sx, sy, radius, 0, TAU);
			ctx.fillStyle = style.color;
			ctx.fill();
			ctx.lineWidth = Math.max(1, s * 0.06);
			ctx.strokeStyle = style.dark;
			ctx.stroke();
		}

		// Anneaux de role, depuis la meme table que le chemin Pixi (`roleVisual`) :
		// un anneau de pression gradue, un halo de poseur d'ecran, une trainee de
		// coupe. L'anneau de possession du porteur reste specifique au Canvas.
		const state = player.state ?? "";
		const role = roleVisual(state);
		if (role.halo) {
			ctx.beginPath();
			ctx.arc(sx, sy, radius * 1.45, 0, TAU);
			ctx.fillStyle = style.color;
			ctx.globalAlpha = 0.2;
			ctx.fill();
			ctx.globalAlpha = 1;
			ctx.strokeStyle = style.dark;
			ctx.lineWidth = Math.max(1, s * 0.035);
			ctx.stroke();
		}
		if (role.trail > 0 && pose) {
			// Meme geometrie que la voie Pixi (`engine2d.buildPlayers`) : une seule
			// grammaire visuelle, mesuree sur la meme frame.
			const tcos = Math.cos(pose.heading);
			const tsin = Math.sin(pose.heading);
			ctx.fillStyle = THEME.text;
			for (let i = 1; i <= 3; i++) {
				const [tx, ty] = project(
					sx,
					sy,
					tcos,
					tsin,
					-radius * (0.8 + i * 0.5),
					0,
				);
				ctx.globalAlpha = (0.62 - i * 0.14) * role.trail;
				ctx.beginPath();
				ctx.arc(tx, ty, radius * (0.42 - i * 0.08), 0, TAU);
				ctx.fill();
			}
			ctx.globalAlpha = 1;
		}
		if (state === "HANDLER") {
			ctx.beginPath();
			ctx.arc(sx, sy, radius * 1.35, 0, TAU);
			ctx.strokeStyle = THEME.possession;
			ctx.lineWidth = Math.max(1.4, s * 0.08);
			ctx.stroke();
		} else if (role.outline > 0) {
			ctx.beginPath();
			ctx.arc(sx, sy, radius * 1.2, 0, TAU);
			ctx.strokeStyle = "rgba(255,255,255,0.35)";
			ctx.globalAlpha = role.outline;
			ctx.lineWidth = Math.max(1, s * 0.05);
			ctx.stroke();
			ctx.globalAlpha = 1;
		}

		if (showNumbers) {
			// Numero clair : sur le maillot d'equipe, un chiffre fonce ne se lisait
			// plus des que le torse est devenu une ellipse.
			ctx.fillStyle = THEME.text;
			ctx.font = `600 ${Math.max(6, Math.round(radius * 0.8))}px system-ui, sans-serif`;
			ctx.textAlign = "center";
			ctx.textBaseline = "middle";
			ctx.fillText(String(player.jersey), sx, sy + radius * 0.06);
		}

		ctx.restore();
	}
};
