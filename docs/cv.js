/* Buscalin - análisis del CV dentro del navegador (el CV no sale de la computadora).
 *  1. textoDesdePdf(): reconstruye el texto como lo leería un sistema automático.
 *  2. evaluarLegibilidad(): % estimado de qué tan bien lo lee un ATS / IA, con chequeos.
 *  3. preconfigurar(): deduce puestos, nivel, zona e inglés y arma una configuración.
 *  Además: el pedido opcional a Claude (PROMPT_IA, ESQUEMA_IA) y configDesdeIA().
 */
(function (root) {
  "use strict";
  const B = (typeof module !== "undefined" && module.exports) ? require("./logica.js") : root.Buscalin;

  function norm(s) {
    return String(s || "").normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase();
  }
  function unicos(lista) {
    const vistos = new Set();
    return lista.filter((x) => { const k = norm(x).trim(); if (!k || vistos.has(k)) return false; vistos.add(k); return true; });
  }

  // ------------------------------------------------------------------
  // 1. PDF -> texto
  // paginas: [{ ancho, alto, items: [{ str, x, y, eol }] }]  (formato de pdf.js)
  // ------------------------------------------------------------------
  function textoDesdePdf(paginas) {
    let texto = "";
    let lineasTot = 0, lineasCorridas = 0;
    paginas.forEach((p) => {
      // Orden de flujo: el orden en que el PDF guarda el texto (lo que ve un ATS simple)
      p.items.forEach((it) => {
        texto += it.str;
        if (it.eol) texto += "\n";
        else if (it.str && !/\s$/.test(it.str)) texto += " ";
      });
      texto += "\n";
      // Columnas: líneas visuales que empiezan lejos del margen izquierdo
      const lineas = [];
      p.items.filter((it) => it.str && it.str.trim()).forEach((it) => {
        let l = lineas.find((l) => Math.abs(l.y - it.y) < 3);
        if (!l) { l = { y: it.y, minX: it.x }; lineas.push(l); }
        l.minX = Math.min(l.minX, it.x);
      });
      if (!lineas.length) return;
      const margen = Math.min.apply(null, lineas.map((l) => l.minX));
      lineasTot += lineas.length;
      lineasCorridas += lineas.filter((l) => l.minX > margen + 0.35 * p.ancho).length;
    });
    texto = texto.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
    return { texto, columnas: lineasTot > 8 && lineasCorridas / lineasTot >= 0.2, paginas: paginas.length };
  }

  // ------------------------------------------------------------------
  // 2. Legibilidad para sistemas automáticos
  // ------------------------------------------------------------------
  const RE_EMAIL = /[\w.+-]+@[\w-]+\.[\w.-]+/;
  const RE_TEL = /(\+?\d[\d\s().-]{7,}\d)/;
  const RE_RANGO = /\b(19|20)\d{2}\s*[-–—]+\s*((19|20)\d{2}|actual(idad)?|presente|hoy|present|current|now|estimad\w*)/gi;
  const RE_MESANIO = /\b(0?[1-9]|1[0-2])\/(19|20)\d{2}\b/g;

  const ROLES = new RegExp("\\b(" + [
    "analista", "desarrollador(a)?", "developer", "programador(a)?", "ingenier[oa]", "engineer", "gerente", "manager",
    "jef[ea]", "l[ií]der", "lead", "head of", "especialista", "specialist", "coordinador(a)?", "asistente", "assistant",
    "auxiliar", "administrativ[oa]", "consultor(a)?", "consultant", "dise[nñ]ador(a)?", "designer", "contador(a)?",
    "vendedor(a)?", "ejecutiv[oa]", "t[eé]cnic[oa]", "responsable", "director(a)?", "recruiter", "reclutador(a)?",
    "business partner", "hrbp", "scientist", "cient[ií]fic[oa]", "operari[oa]", "supervisor(a)?", "encargad[oa]",
    "representante", "agente", "docente", "profesor(a)?", "enfermer[oa]", "m[eé]dic[oa]", "abogad[oa]", "psic[oó]log[oa]",
    "arquitect[oa]", "cajer[oa]", "repositor(a)?", "chofer", "cociner[oa]", "product owner", "scrum master", "tester",
    "community manager", "asesor(a)?", "secretari[oa]", "recepcionista", "comprador(a)?", "planner",
  ].join("|") + ")\\b", "i");

  function chequeo(ok, nombre, peso, detalle, consejo) {
    return { ok: !!ok, nombre, peso, detalle: detalle || "", consejo: ok ? "" : (consejo || "") };
  }

  function evaluarLegibilidad(texto, meta) {
    meta = meta || {};
    const t = texto || "";
    const n = norm(t);
    const palabras = (t.match(/\S+/g) || []).length;
    const ch = [];

    const hayTexto = t.replace(/\s/g, "").length >= 400;
    ch.push(chequeo(hayTexto, "El texto se puede extraer", 15,
      hayTexto ? `${palabras} palabras legibles.` : "Casi no hay texto seleccionable.",
      "Tu CV parece ser una imagen o un escaneo. Los sistemas automáticos no pueden leerlo: exportalo desde Word o Google Docs como PDF con texto."));
    if (!hayTexto) {
      return { puntaje: 5, nivel: "Muy baja", chequeos: ch, palabras };
    }

    const iEmail = t.search(RE_EMAIL), iTel = t.search(RE_TEL);
    ch.push(chequeo(iEmail >= 0, "Email", 8, iEmail >= 0 ? t.match(RE_EMAIL)[0] : "", "No encontramos un email. Escribilo como texto (no como ícono o imagen)."));
    ch.push(chequeo(iTel >= 0, "Teléfono", 4, "", "No encontramos un teléfono escrito como texto."));

    const secc = [
      ["Sección de experiencia", 10, /experiencia|experience|trayectoria|antecedentes laborales|historial laboral/],
      ["Sección de educación", 6, /educacion|formacion|estudios|education/],
      ["Sección de habilidades", 4, /habilidades|aptitudes|competencias|skills|herramientas|conocimientos/],
      ["Perfil o resumen", 3, /perfil|sobre mi|resumen|summary|about me|objetivo/],
    ];
    secc.forEach(([nombre, peso, re]) => ch.push(chequeo(re.test(n), nombre, peso, "",
      `Agregá un título claro y estándar para esta sección (por ejemplo “${nombre.replace("Sección de ", "").replace(/^./, (c) => c.toUpperCase())}”).`)));

    const iContacto = [iEmail, iTel].filter((i) => i >= 0);
    const posContacto = iContacto.length ? Math.min.apply(null, iContacto) / t.length : 1;
    const ordenOk = posContacto <= 0.25;
    ch.push(chequeo(ordenOk, "Orden de lectura", 20,
      ordenOk ? "Los datos de contacto aparecen al principio." : `Los datos de contacto aparecen recién al ${Math.round(posContacto * 100)}% del texto.`,
      "Un sistema automático lee tu CV en otro orden que el que ves. Suele pasar con plantillas de Canva o cuadros de texto. Armalo en un procesador de texto, de arriba hacia abajo: nombre y contacto, perfil, experiencia, educación, habilidades."));

    ch.push(chequeo(!meta.columnas, "Una sola columna", 12, meta.columnas ? "Detectamos un diseño en columnas." : "",
      "Los diseños en dos columnas suelen mezclarse al leerse automáticamente. Usá una sola columna."));

    const fechas = (t.match(RE_RANGO) || []).length + (t.match(RE_MESANIO) || []).length;
    ch.push(chequeo(fechas >= 2, "Fechas reconocibles", 6, `${fechas} períodos con fecha.`,
      "Indicá las fechas de cada puesto con un formato simple, como “2021 - 2023” o “03/2021 - Actualidad”."));

    const raros = (t.match(/[-�]/g) || []).length;
    const espaciadas = /(?:\b\p{L} ){5,}\p{L}\b/u.test(t);
    ch.push(chequeo(raros < 3 && !espaciadas, "Sin símbolos ni letras separadas", 4,
      raros ? `${raros} símbolos no reconocibles.` : (espaciadas ? "Hay palabras con letras separadas por espacios." : ""),
      "Evitá íconos en lugar de texto y títulos con letras espaciadas (“E X P E R I E N C I A”): se leen como basura."));

    const largoOk = palabras >= 200 && palabras <= 1300;
    ch.push(chequeo(largoOk, "Extensión adecuada", 4, `${palabras} palabras.`,
      palabras < 200 ? "Es muy corto: contá qué hiciste y logros en cada puesto." : "Es muy largo: resumí en 1 o 2 páginas."));

    const cerca = iContacto.length ? t.slice(Math.max(0, Math.min.apply(null, iContacto) - 250), Math.min.apply(null, iContacto) + 250) : t.slice(0, 400);
    const tituloOk = ROLES.test(cerca) || ROLES.test(t.slice(0, 300));
    ch.push(chequeo(tituloOk, "Título profesional junto a tus datos", 4, "",
      "Poné tu título profesional (ej. “Analista de Recursos Humanos”) debajo de tu nombre: es lo primero que buscan."));

    const total = ch.reduce((s, c) => s + c.peso, 0);
    const puntaje = Math.round(ch.reduce((s, c) => s + (c.ok ? c.peso : 0), 0) / total * 100);
    const nivel = puntaje >= 90 ? "Excelente" : puntaje >= 75 ? "Buena" : puntaje >= 50 ? "Regular" : "Baja";
    return { puntaje, nivel, chequeos: ch, palabras };
  }

  // ------------------------------------------------------------------
  // 3. Perfil -> preconfiguración
  // ------------------------------------------------------------------
  const AREAS = [
    { id: "rrhh", nombre: "Recursos Humanos",
      claves: ["rrhh", "recursos humanos", "talento", "people", "seleccion", "reclutamiento", "capital humano", "onboarding", "clima", "cultura", "desarrollo organizacional", "hrbp", "human resources", "recruiter", "evaluacion de desempeno", "capacitacion", "colaborador"],
      busqueda: ["recursos humanos", "RRHH", "talento", "people", "HR business partner"],
      incluye: ["rrhh", "recursos humanos", "human resources", "hr", "hrbp", "people", "talent", "talento", "capital humano", "seleccion", "recruiter", "recruiting", "reclutamiento", "cultura", "desarrollo organizacional", "onboarding", "compensaciones", "beneficios", "capacitacion"],
      liderazgo: ["jefe de recursos humanos", "jefa de recursos humanos", "HR manager", "head of people", "responsable de RRHH"] },
    { id: "it", nombre: "Desarrollo de software",
      claves: ["desarrollador", "developer", "programador", "software", "python", "java", "javascript", "typescript", "react", "node", "backend", "frontend", "full stack", "git", "api rest"],
      busqueda: ["desarrollador", "developer", "software engineer", "programador"],
      incluye: ["developer", "desarrollador", "desarrolladora", "programador", "programadora", "engineer", "ingeniero", "ingeniera", "software", "backend", "frontend", "full stack", "fullstack"],
      liderazgo: ["tech lead", "engineering manager", "líder técnico"] },
    { id: "datos", nombre: "Datos y análisis",
      claves: ["datos", "data", "analytics", "power bi", "sql", "tableau", "business intelligence", "estadistica", "dashboard", "kpi", "looker"],
      busqueda: ["analista de datos", "data analyst", "business intelligence", "analista BI"],
      incluye: ["data", "datos", "bi", "analytics", "business intelligence"],
      liderazgo: ["data manager", "head of data", "líder de datos"] },
    { id: "admin", nombre: "Administración y finanzas",
      claves: ["administracion", "administrativo", "administrativa", "contable", "contabilidad", "contador", "facturacion", "tesoreria", "conciliaciones", "cuentas a pagar", "cuentas a cobrar", "finanzas", "impuestos", "arca", "afip", "presupuesto", "auditoria"],
      busqueda: ["analista administrativo", "administrativo contable", "analista contable", "administración y finanzas"],
      incluye: ["administrativo", "administrativa", "administracion", "contable", "contador", "contadora", "tesoreria", "finanzas", "facturacion", "cuentas"],
      liderazgo: ["jefe de administración", "responsable de administración", "gerente administrativo"] },
    { id: "ventas", nombre: "Ventas y comercial",
      claves: ["ventas", "vendedor", "comercial", "clientes", "sales", "prospeccion", "negociacion", "crm", "objetivos comerciales", "cartera de clientes"],
      busqueda: ["ejecutivo comercial", "vendedor", "asesor comercial", "ventas"],
      incluye: ["comercial", "ventas", "vendedor", "vendedora", "sales", "cuentas", "asesor", "asesora", "ejecutivo", "ejecutiva"],
      liderazgo: ["jefe de ventas", "gerente comercial", "sales manager"] },
    { id: "marketing", nombre: "Marketing y comunicación",
      claves: ["marketing", "comunicacion", "redes sociales", "community", "contenido", "seo", "campanas", "branding", "social media", "publicidad"],
      busqueda: ["marketing", "analista de marketing", "community manager", "comunicación"],
      incluye: ["marketing", "comunicacion", "community", "contenido", "social media", "brand", "marca", "digital"],
      liderazgo: ["jefe de marketing", "marketing manager", "head of marketing"] },
    { id: "atencion", nombre: "Atención al cliente",
      claves: ["atencion al cliente", "customer", "soporte", "call center", "reclamos", "mesa de ayuda", "help desk", "servicio al cliente"],
      busqueda: ["atención al cliente", "customer service", "soporte", "customer success"],
      incluye: ["atencion", "cliente", "clientes", "customer", "soporte", "support", "service", "success", "call center"],
      liderazgo: ["supervisor de atención al cliente", "customer service manager"] },
    { id: "logistica", nombre: "Logística y compras",
      claves: ["logistica", "supply chain", "deposito", "almacen", "compras", "abastecimiento", "inventario", "distribucion", "stock", "proveedores", "comercio exterior"],
      busqueda: ["logística", "analista de compras", "supply chain", "comercio exterior"],
      incluye: ["logistica", "compras", "supply", "deposito", "almacen", "abastecimiento", "stock", "comercio exterior", "inventario"],
      liderazgo: ["jefe de logística", "gerente de logística", "supply chain manager"] },
    { id: "diseno", nombre: "Diseño",
      claves: ["diseno", "disenador", "ux", "ui", "figma", "grafico", "adobe", "illustrator", "photoshop", "experiencia de usuario"],
      busqueda: ["diseñador", "diseñador UX", "diseñador gráfico", "UX/UI"],
      incluye: ["diseno", "disenador", "disenadora", "designer", "ux", "ui", "grafico", "grafica"],
      liderazgo: ["design lead", "líder de diseño"] },
    { id: "proyectos", nombre: "Proyectos y producto",
      claves: ["proyectos", "project manager", "pmo", "scrum", "agile", "product owner", "gestion de proyectos", "jira", "roadmap"],
      busqueda: ["project manager", "gestión de proyectos", "product owner", "PMO"],
      incluye: ["project", "proyecto", "proyectos", "pmo", "product", "scrum", "agile"],
      liderazgo: ["head of projects", "gerente de proyectos"] },
  ];

  function contar(n, clave) {
    const re = new RegExp("\\b" + norm(clave).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\b", "g");
    return (n.match(re) || []).length;
  }

  const SENIORITY_RE = /\b(sr\.?|ssr\.?|jr\.?|senior|semi ?senior|junior|trainee|semisenior)(?=\s|$|[.,|])/gi;

  // Segmentos cortos que parecen nombres de puesto, en orden de aparición
  function titulos(texto) {
    const res = [];
    texto.split(/\n/).forEach((linea) => {
      const actual = /actual|presente|hoy|present|current/i.test(linea);
      linea.split(/\s[|•·–—]\s|\s\|\s|\|/).forEach((seg) => {
        seg = seg.replace(/\b(19|20)\d{2}\b.*?(actualidad|actual|presente|hoy|\d{4})?/i, "").replace(/^[\s\-–—|:]+|[\s\-–—|:]+$/g, "").trim();
        if (!seg || /@|https?:|www\.|\d{4,}/.test(seg)) return;
        const pal = seg.split(/\s+/).length;
        if (pal < 1 || pal > 7 || /[.;:]$/.test(seg) || !ROLES.test(seg)) return;
        res.push({ texto: seg, actual, sr: /\b(sr\.?|senior)\b/i.test(seg) });
      });
    });
    return res;
  }

  function limpiarTitulo(s) {
    return s.replace(SENIORITY_RE, " ").replace(/[.,]/g, " ").replace(/\s+de\s*$/i, "").replace(/\s+/g, " ").trim().toLowerCase();
  }

  // Para cada mención de "inglés" se toma el calificativo MÁS CERCANO
  // (así "Excel avanzado, Python básico. Inglés intermedio" da intermedio).
  const NIVELES_CV = [
    ["C2", /nativ\w*|bilingu\w*|\bc2\b/g],
    ["B2", /intermedio[\s\-/]*(avanzado|alto)|upper[\s-]*intermediate|\bb2\b/g],
    ["C1", /avanzad[oa]|fluid[oa]|fluent|advanced|\bc1\b/g],
    ["B1", /intermedi[oa]|intermediate|conversacional|\bb1\b/g],
    ["A2", /basic[oa]|elemental|\ba[12]\b/g],
  ];
  function nivelIngles(texto) {
    const n = norm(texto);
    const orden = { A2: 1, B1: 2, B2: 3, C1: 4, C2: 5 };
    let mejor = "";
    const re = /\b(ingles|english)\b/g;
    let m;
    while ((m = re.exec(n))) {
      const ini = Math.max(0, m.index - 30), fin = m.index + m[0].length + 45;
      const ventana = n.slice(ini, fin);
      let cerca = null;
      NIVELES_CV.forEach(([nivel, patron]) => {
        patron.lastIndex = 0;
        let q;
        while ((q = patron.exec(ventana))) {
          const qs = ini + q.index, qe = qs + q[0].length;
          const dist = qs >= m.index + m[0].length ? qs - (m.index + m[0].length) : m.index - qe;
          // a igual distancia gana el más largo ("intermedio-avanzado" sobre "intermedio")
          if (!cerca || dist < cerca.dist || (dist === cerca.dist && q[0].length > cerca.largo)) cerca = { nivel, dist, largo: q[0].length };
        }
      });
      if (cerca && (!mejor || orden[cerca.nivel] > orden[mejor])) mejor = cerca.nivel;
    }
    return mejor;
  }

  const CIUDADES = [
    ["cordoba", "Córdoba, Argentina"], ["rosario", "Rosario, Santa Fe, Argentina"], ["santa fe", "Santa Fe, Argentina"],
    ["mendoza", "Mendoza, Argentina"], ["tucuman", "Tucumán, Argentina"], ["mar del plata", "Mar del Plata, Buenos Aires, Argentina"],
    ["neuquen", "Neuquén, Argentina"], ["salta", "Salta, Argentina"], ["la plata", "La Plata, Buenos Aires, Argentina"],
    ["bahia blanca", "Bahía Blanca, Buenos Aires, Argentina"], ["san juan", "San Juan, Argentina"], ["corrientes", "Corrientes, Argentina"],
    ["posadas", "Posadas, Misiones, Argentina"], ["parana", "Paraná, Entre Ríos, Argentina"],
  ];

  function ubicacion(texto) {
    // Se busca primero cerca de los datos de contacto (ahí suele estar el domicilio)
    const i = texto.search(RE_EMAIL) >= 0 ? texto.search(RE_EMAIL) : texto.search(RE_TEL);
    const zonaContacto = norm(i >= 0 ? texto.slice(Math.max(0, i - 300), i + 300) : texto.slice(0, 600));
    const todo = norm(texto);
    const zonas = [];
    ["norte", "oeste", "sur"].forEach((z) => {
      if (new RegExp("zona " + z).test(zonaContacto) || new RegExp("\\bzona " + z + "\\b").test(todo)) zonas.push("Zona " + z[0].toUpperCase() + z.slice(1));
    });
    ["Zona Norte", "Zona Oeste", "Zona Sur"].forEach((z) => {
      if (!zonas.includes(z) && B.PRESETS[z].some((loc) => loc.length > 5 && new RegExp("\\b" + loc + "\\b").test(zonaContacto))) zonas.push(z);
    });
    const caba = /\bcaba\b|capital federal|ciudad autonoma|buenos aires/.test(zonaContacto) || zonas.length > 0;
    if (caba) return { busqueda: "Buenos Aires, Argentina", zonas: ["CABA"].concat(zonas), texto: ["Buenos Aires"].concat(zonas).join(", "), otros: [] };
    for (const [clave, etiqueta] of CIUDADES) {
      if (new RegExp("\\b" + clave + "\\b").test(zonaContacto)) return { busqueda: etiqueta, zonas: [], texto: etiqueta, otros: [clave] };
    }
    return { busqueda: "Argentina", zonas: [], texto: "", otros: [] };
  }

  const RE_ESTUDIOS = /licenciatura|tecnicatura|universidad|ingenieria en|carrera|secundario|bachiller|maestria|posgrado|diplomatura|curso|instituto|colegio|escuela|educacion|formacion/;

  function aniosExperiencia(texto) {
    const n = norm(texto);
    const explicito = n.match(/(?:mas de|\+)\s*(\d{1,2})\s*anos/) || n.match(/(\d{1,2})\s*anos de experiencia/);
    if (explicito) return Number(explicito[1]);
    // Si no lo dice, se cuenta desde el primer período laboral (sin contar estudios)
    const anios = [];
    texto.split("\n").forEach((linea) => {
      if (RE_ESTUDIOS.test(norm(linea))) return;
      const re = new RegExp(RE_RANGO.source, "gi");
      let m;
      while ((m = re.exec(linea))) anios.push(Number(m[0].match(/(19|20)\d{2}/)[0]));
    });
    if (!anios.length) return null;
    return Math.max(0, new Date().getFullYear() - Math.min.apply(null, anios));
  }

  function preconfigurar(texto) {
    const n = norm(texto);
    const tit = titulos(texto);
    const notas = [];

    // Área: palabras clave en todo el CV, con más peso en los títulos
    const textoTitulos = norm(tit.map((t) => t.texto).join(" | "));
    const puntajes = AREAS.map((a) => ({
      a, p: a.claves.reduce((s, k) => s + contar(n, k) + 3 * contar(textoTitulos, k), 0),
    })).sort((x, y) => y.p - x.p);
    const area = puntajes[0].p > 0 ? puntajes[0].a : null;
    const area2 = area && puntajes[1].p >= 0.6 * puntajes[0].p ? puntajes[1].a : null;

    // Puestos: el actual primero, sin nivel (sr/jr) ni repetidos
    // Se descartan puestos pasados de otro rubro (ej. un trabajo anterior que ya dejó)
    const delRubro = (t) => !area || t.actual || area.claves.some((k) => contar(norm(t.texto), k) > 0);
    const ordenados = tit.filter((t) => t.actual).concat(tit.filter((t) => !t.actual && delRubro(t)));
    const puestos = unicos(ordenados.map((t) => limpiarTitulo(t.texto))).slice(0, 3);

    const anios = aniosExperiencia(texto);
    const esSr = tit.some((t) => t.sr) || (anios !== null && anios >= 5);
    const seniority = esSr ? "senior" : (anios !== null && anios >= 2) ? "semi senior" : "junior";
    const lidera = /\b(lider|lidero|liderazgo|jefe|jefa|coordin\w*|a cargo de|equipo de \d+|team lead|manager|gerente|supervis\w*)/.test(n);

    const ing = nivelIngles(texto);
    if (!ing) notas.push("No encontramos tu nivel de inglés en el CV: dejamos “Básico (A2)”. Cambialo si tenés más.");
    const nivelMax = { C2: "sin_limite", C1: "C1", B2: "B2", B1: "B1", A2: "A2" }[ing] || "A2";

    const ubic = ubicacion(texto);
    if (!ubic.texto) notas.push("No encontramos dónde vivís: revisá las zonas en el paso 3.");
    if (!area) notas.push("No pudimos identificar tu rubro: completá los puestos a mano.");

    const c = B.configVacia();
    const terminosBase = unicos(puestos.concat(area ? area.busqueda : [])).slice(0, 7);
    if (terminosBase.length) c.busquedas.push({ terminos: terminosBase, ubicacion: ubic.busqueda });
    if (area && esSr && lidera) c.busquedas.push({ terminos: area.liderazgo.slice(), ubicacion: ubic.busqueda });
    if (area && ubic.busqueda !== "Argentina") c.busquedas.push({ terminos: area.busqueda.slice(0, 4), ubicacion: "Argentina" });
    if (!c.busquedas.length) c.busquedas.push({ terminos: [], ubicacion: ubic.busqueda });

    c.titulo_incluye = area ? unicos(area.incluye.concat(area2 ? area2.incluye : [])) : [];
    c.excluir = ["pasante", "pasantia", "trainee", "becario"];
    if (seniority !== "junior") c.excluir.push("junior", "jr");
    if (seniority === "senior") c.excluir.push("asistente", "auxiliar");
    if (seniority === "junior") c.excluir.push("senior", "sr", "gerente", "jefe", "head", "director");

    c.ingles.nivel_maximo = nivelMax;
    c.lugares = [];
    ubic.zonas.forEach((z) => { c.lugares = c.lugares.concat(B.PRESETS[z]); });
    c.lugares = unicos(c.lugares.concat(ubic.otros));
    c.filtrar_ubicacion = c.lugares.length > 0;

    return {
      config: c,
      perfil: {
        puestos, area: area ? area.nombre : "", area2: area2 ? area2.nombre : "",
        anios, seniority, lidera, ingles: ing || "no lo menciona", ubicacion: ubic.texto || "no encontrada",
      },
      notas,
    };
  }

  // ------------------------------------------------------------------
  // 4. Análisis opcional con Claude
  // ------------------------------------------------------------------
  const PROMPT_IA = [
    "Sos especialista en selección de personal y en sistemas de seguimiento de candidatos (ATS) de Argentina.",
    "Vas a recibir un CV: como documento (si es PDF) y como el texto plano que extrae un sistema automático, en el orden en que lo extrae.",
    "",
    "Tarea 1 - Legibilidad. Evaluá qué tan bien un sistema automático (un ATS o una IA que preselecciona) puede leer y entender este CV.",
    "Considerá: si el texto plano conserva el orden lógico; si se puede asociar sin ambigüedad cada puesto con su empresa y sus fechas;",
    "si hay columnas, tablas, íconos o gráficos que se pierden; si están los datos de contacto; si las habilidades y logros usan términos",
    "que un reclutador buscaría. Dá un puntaje de 0 a 100, un veredicto de una oración, y problemas y sugerencias concretos y breves,",
    "citando el CV cuando ayude. No inventes problemas: si algo está bien, no lo menciones.",
    "",
    "Tarea 2 - Búsqueda. Deducí qué empleo le conviene buscar a la persona ahora: su puesto actual y el siguiente paso natural de su",
    "carrera, no puestos de su pasado que ya dejó atrás. Armá hasta 4 búsquedas para LinkedIn Argentina. Cada búsqueda tiene una lista",
    "de nombres de puesto tal como aparecen en los avisos (en español y, si en su rubro es habitual, también en inglés; hasta 8 por",
    "búsqueda) y una ubicación como la escribe LinkedIn (\"Buenos Aires, Argentina\", \"Córdoba, Argentina\", o \"Argentina\" para todo",
    "el país; las ofertas fuera de su zona solo le van a llegar si son remotas).",
    "titulo_incluye: palabras sueltas en minúscula y sin tildes que deberían aparecer en el título de un aviso relevante para ella.",
    "excluir: palabras sueltas que indican avisos que no le corresponden (nivel muy inferior, pasantías, tareas que dejó atrás).",
    "zonas: cuáles de CABA, Zona Norte, Zona Oeste y Zona Sur del Gran Buenos Aires le quedan razonables según dónde vive",
    "(lista vacía si no vive en el AMBA). nivel_ingles: el que declara el CV, o no_menciona.",
    "Escribí en español neutro rioplatense y con frases cortas.",
  ].join("\n");

  const arr = (items) => ({ type: "array", items });
  const ESQUEMA_IA = {
    type: "object",
    additionalProperties: false,
    required: ["puntaje_legibilidad", "veredicto", "problemas", "sugerencias", "puesto_actual", "seniority",
      "anios_experiencia", "area", "ubicacion_persona", "nivel_ingles", "busquedas", "titulo_incluye", "excluir", "zonas"],
    properties: {
      puntaje_legibilidad: { type: "integer" },
      veredicto: { type: "string" },
      problemas: arr({ type: "string" }),
      sugerencias: arr({ type: "string" }),
      puesto_actual: { type: "string" },
      seniority: { type: "string", enum: ["trainee", "junior", "semi senior", "senior", "lider"] },
      anios_experiencia: { type: "integer" },
      area: { type: "string" },
      ubicacion_persona: { type: "string" },
      nivel_ingles: { type: "string", enum: ["no_menciona", "A1", "A2", "B1", "B2", "C1", "C2"] },
      busquedas: arr({
        type: "object", additionalProperties: false, required: ["puestos", "ubicacion"],
        properties: { puestos: arr({ type: "string" }), ubicacion: { type: "string" } },
      }),
      titulo_incluye: arr({ type: "string" }),
      excluir: arr({ type: "string" }),
      zonas: arr({ type: "string", enum: ["CABA", "Zona Norte", "Zona Oeste", "Zona Sur"] }),
    },
  };

  function configDesdeIA(r) {
    const c = B.configVacia();
    c.busquedas = (r.busquedas || []).slice(0, 6).map((b) => ({
      terminos: unicos((b.puestos || []).map(String)).slice(0, 8),
      ubicacion: String(b.ubicacion || "Argentina"),
    })).filter((b) => b.terminos.length);
    c.titulo_incluye = unicos((r.titulo_incluye || []).map((s) => norm(s).trim()));
    c.excluir = unicos((r.excluir || []).map((s) => norm(s).trim()));
    c.ingles.nivel_maximo = { C2: "sin_limite", C1: "C1", B2: "B2", B1: "B1", A2: "A2", A1: "A2" }[r.nivel_ingles] || "A2";
    c.lugares = [];
    (r.zonas || []).forEach((z) => { if (B.PRESETS[z]) c.lugares = c.lugares.concat(B.PRESETS[z]); });
    c.lugares = unicos(c.lugares);
    c.filtrar_ubicacion = c.lugares.length > 0;
    return c;
  }

  const api = { textoDesdePdf, evaluarLegibilidad, preconfigurar, configDesdeIA, PROMPT_IA, ESQUEMA_IA, AREAS, _titulos: titulos };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.BuscalinCV = api;
})(this);
