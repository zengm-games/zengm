/** Contexte Canvas 2D enregistreur : permet de tester le rendu sans navigateur. */
                                                           

                            
	               
	                
	                   
	                     
  

export class RecordingContext                              {
	calls                ;
	fillStyle        ;
	strokeStyle        ;
	lineWidth        ;
	lineCap        ;
	font        ;
	textAlign        ;
	textBaseline        ;
	globalAlpha        ;

	constructor() {
		this.calls = [];
		this.fillStyle = "#000";
		this.strokeStyle = "#000";
		this.lineWidth = 1;
		this.lineCap = "butt";
		this.font = "";
		this.textAlign = "start";
		this.textBaseline = "alphabetic";
		this.globalAlpha = 1;
	}

	        record(method        , args           )       {
		this.calls.push({
			method,
			args,
			fillStyle: this.fillStyle,
			strokeStyle: this.strokeStyle,
		});
	}

	save()       {
		this.record("save", []);
	}
	restore()       {
		this.record("restore", []);
	}
	translate(x        , y        )       {
		this.record("translate", [x, y]);
	}
	scale(x        , y        )       {
		this.record("scale", [x, y]);
	}
	beginPath()       {
		this.record("beginPath", []);
	}
	closePath()       {
		this.record("closePath", []);
	}
	moveTo(x        , y        )       {
		this.record("moveTo", [x, y]);
	}
	lineTo(x        , y        )       {
		this.record("lineTo", [x, y]);
	}
	arc(x        , y        , r        , s        , e        )       {
		this.record("arc", [x, y, r, s, e]);
	}
	ellipse(
		x        ,
		y        ,
		rx        ,
		ry        ,
		rot        ,
		s        ,
		e        ,
	)       {
		this.record("ellipse", [x, y, rx, ry, rot, s, e]);
	}
	rect(x        , y        , w        , h        )       {
		this.record("rect", [x, y, w, h]);
	}
	fill()       {
		this.record("fill", []);
	}
	stroke()       {
		this.record("stroke", []);
	}
	fillRect(x        , y        , w        , h        )       {
		this.record("fillRect", [x, y, w, h]);
	}
	strokeRect(x        , y        , w        , h        )       {
		this.record("strokeRect", [x, y, w, h]);
	}
	clearRect(x        , y        , w        , h        )       {
		this.record("clearRect", [x, y, w, h]);
	}
	setLineDash(segments          )       {
		this.record("setLineDash", [segments]);
	}
	fillText(text        , x        , y        )       {
		this.record("fillText", [text, x, y]);
	}
	measureText(text        )                    {
		return { width: text.length * 6 };
	}

	/** Tous les textes dessines (pour verifier le HUD). */
	texts()           {
		return this.calls
			.filter((call) => call.method === "fillText")
			.map((call) => String(call.args[0]));
	}

	count(method        )         {
		return this.calls.filter((call) => call.method === method).length;
	}

	reset()       {
		this.calls = [];
	}
}
