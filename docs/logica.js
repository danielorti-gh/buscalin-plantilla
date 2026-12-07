/* Buscalin - lógica del panel (sin dependencias del navegador, testeable con Node).
 * Convierte entre el formulario amigable y el archivo config.yaml que usa el programa. */
(function (root) {
  "use strict";

  // Cómo figura CABA en LinkedIn. Se aceptan si la ubicación EMPIEZA así.
  const CABA = [
    "ciudad autonoma de buenos aires",
    "capital federal",
    "caba",
    "buenos aires, provincia de buenos aires",
    "buenos aires y alrededores",
  ];

  // Localidades del conurbano. En config.yaml van en "zonas" (se exige que la
  // ubicación diga "Buenos Aires", así "San Martín, Mendoza" no cuenta).
  const PRESETS = {
    "CABA": CABA,
    "Zona Norte": [
      "vicente lopez", "olivos", "florida", "munro", "la lucila", "san isidro", "martinez",
      "acassuso", "beccar", "boulogne", "san fernando", "victoria", "tigre", "nordelta",
      "benavidez", "general pacheco", "don torcuato", "escobar", "garin", "pilar", "del viso",
      "malvinas argentinas", "san miguel", "jose c. paz",
    ],
    "Zona Oeste": [
      "general san martin", "san martin", "villa ballester", "tres de febrero", "caseros",
      "ciudadela", "haedo", "moron", "castelar", "ituzaingo", "hurlingham", "merlo", "moreno",
      "la matanza", "ramos mejia", "san justo",
    ],
    "Zona Sur": [
      "avellaneda", "lanus", "lomas de zamora", "banfield", "temperley", "quilmes", "bernal",
      "berazategui", "florencio varela", "almirante brown", "adrogue", "esteban echeverria",
      "ezeiza", "la plata",
    ],
  };
  const CONURBANO = new Set(
    [].concat(PRESETS["Zona Norte"], PRESETS["Zona Oeste"], PRESETS["Zona Sur"])
  );

  const NIVELES = [
    { codigo: "A2", texto: "Básico (A2)" },
    { codigo: "B1", texto: "Intermedio (B1)" },
    { codigo: "B2", texto: "Intermedio-avanzado (B2)" },
    { codigo: "C1", texto: "Avanzado (C1)" },
    { codigo: "sin_limite", texto: "Sin límite" },
  ];

  const SOLO_PAIS = ["argentina"];
  const PROVINCIA_VAGA = ["provincia de buenos aires, argentina"];

  function norm(s) {
    return String(s || "").normalize("NFKD").replace(/[̀-ͯ]/g, "")
      .toLowerCase().replace(/\s+/g, " ").trim();
  }

  function unicos(lista) {
    const vistos = new Set();
    return lista.filter((x) => {
      const k = norm(x);
      if (!k || vistos.has(k)) return false;
      vistos.add(k);
      return true;
    });
  }

  // '"recursos humanos" OR RRHH'  <->  ["recursos humanos", "RRHH"]
  function parseKeywords(k) {
    return String(k || "").split(/\s+OR\s+/i)
      .map((t) => t.trim().replace(/^["']+|["']+$/g, "").trim())
      .filter(Boolean);
  }
  function buildKeywords(terminos) {
    return terminos.map((t) => {
      const limpio = String(t).replace(/"/g, "").trim();
      return /\s/.test(limpio) ? `"${limpio}"` : limpio;
    }).filter(Boolean).join(" OR ");
  }

  function configVacia() {
    return {
      busquedas: [],
      titulo_incluye: [],
      excluir: [],
      empresas_excluidas: [],
      ingles: { activo: true, nivel_maximo: "B1", descartar_avisos_en_ingles: true },
      filtrar_ubicacion: true,
      lugares: [],
      aceptar_solo_pais: true,
      aceptar_provincia_vaga: true,
      ventana_minutos: 60,
      max_paginas: 3,
      greenhouse: [],
      lever: [],
    };
  }

  // Objeto leído de config.yaml  ->  modelo del formulario
  function desdeObjeto(o) {
    o = o || {};
    const f = o.filtros || {};
    const u = f.ubicacion;
    const ing = f.ingles || {};
    const c = configVacia();
    c.busquedas = (o.linkedin || []).map((b) => ({
      terminos: parseKeywords(b.keywords),
      ubicacion: b.ubicacion || "",
    }));
    c.titulo_incluye = (f.titulo_incluye || []).map(String);
    c.excluir = (f.excluir || []).map(String);
    c.empresas_excluidas = (f.empresas_excluidas || []).map(String);
    c.ingles = {
      activo: ing.activo !== false,
      nivel_maximo: String(ing.nivel_maximo || "B1"),
      descartar_avisos_en_ingles: ing.descartar_avisos_en_ingles !== false,
    };
    c.filtrar_ubicacion = !!u;
    if (u) {
      c.lugares = unicos([].concat(u.generales || [], u.zonas || []).map(String));
      c.aceptar_solo_pais = (u.solo_pais || []).length > 0;
      c.aceptar_provincia_vaga = (u.a_confirmar || []).length > 0;
    }
    if (o.ventana_minutos) c.ventana_minutos = Number(o.ventana_minutos);
    if (o.max_paginas) c.max_paginas = Number(o.max_paginas);
    c.greenhouse = (o.greenhouse || []).map(String);
    c.lever = (o.lever || []).map(String);
    return c;
  }

  // Modelo del formulario  ->  objeto equivalente a config.yaml
  function aObjeto(c) {
    const filtros = {
      titulo_incluye: unicos(c.titulo_incluye),
      excluir: unicos(c.excluir),
      empresas_excluidas: unicos(c.empresas_excluidas),
      ingles: {
        activo: !!c.ingles.activo,
        nivel_maximo: c.ingles.nivel_maximo,
        descartar_avisos_en_ingles: !!c.ingles.descartar_avisos_en_ingles,
      },
    };
    if (c.filtrar_ubicacion) {
      const lugares = unicos(c.lugares).map(norm);
      filtros.ubicacion = {
        generales: lugares.filter((l) => !CONURBANO.has(l)),
        zonas: lugares.filter((l) => CONURBANO.has(l)),
        solo_pais: c.aceptar_solo_pais ? SOLO_PAIS.slice() : [],
        a_confirmar: c.aceptar_provincia_vaga ? PROVINCIA_VAGA.slice() : [],
      };
    }
    return {
      ventana_minutos: Number(c.ventana_minutos) || 60,
      max_paginas: Number(c.max_paginas) || 3,
      linkedin: c.busquedas
        .filter((b) => b.terminos.length)
        .map((b) => ({ keywords: buildKeywords(b.terminos), ubicacion: (b.ubicacion || "").trim() })),
      greenhouse: unicos(c.greenhouse),
      lever: unicos(c.lever),
      filtros,
    };
  }

  // ---- YAML (formato fijo y comentado, para que se entienda al abrirlo) ----
  function q(s) {
    return "'" + String(s).replace(/'/g, "''") + "'";
  }
  function lista(nombre, items, sangria) {
    const pad = " ".repeat(sangria);
    if (!items.length) return `${pad}${nombre}: []\n`;
    return `${pad}${nombre}:\n` + items.map((i) => `${pad}  - ${q(i)}\n`).join("");
  }

  function aYaml(c) {
    const o = aObjeto(c);
    const f = o.filtros;
    let y = "";
    y += "# ============================================================\n";
    y += "#  Buscalin - configuración\n";
    y += "#  Generada con el panel de Buscalin. Podés volver a editarla ahí\n";
    y += "#  (botón \"Cargar mi configuración actual\").\n";
    y += "# ============================================================\n\n";
    y += "# Mira las ofertas publicadas en los últimos N minutos (corre cada 30).\n";
    y += `ventana_minutos: ${o.ventana_minutos}\n`;
    y += `max_paginas: ${o.max_paginas}\n\n`;
    y += "# Búsquedas en LinkedIn\n";
    if (!o.linkedin.length) y += "linkedin: []\n";
    else {
      y += "linkedin:\n";
      o.linkedin.forEach((b) => {
        y += `  - keywords: ${q(b.keywords)}\n`;
        y += `    ubicacion: ${q(b.ubicacion)}\n`;
      });
    }
    y += "\n# Portales de empleo de empresas puntuales (opcional)\n";
    y += lista("greenhouse", o.greenhouse, 0);
    y += lista("lever", o.lever, 0);
    y += "\nfiltros:\n";
    y += "  # El título debe contener alguna de estas palabras (vacío = todas)\n";
    y += lista("titulo_incluye", f.titulo_incluye, 2);
    y += "  # Palabras que descartan la oferta\n";
    y += lista("excluir", f.excluir, 2);
    y += lista("empresas_excluidas", f.empresas_excluidas, 2);
    y += "\n  # Inglés: nivel máximo que puede pedir la oferta (A2, B1, B2, C1, sin_limite)\n";
    y += "  ingles:\n";
    y += `    activo: ${f.ingles.activo}\n`;
    y += `    nivel_maximo: ${f.ingles.nivel_maximo}\n`;
    y += `    descartar_avisos_en_ingles: ${f.ingles.descartar_avisos_en_ingles}\n`;
    if (f.ubicacion) {
      y += "\n  # Lugares aceptados. Fuera de ellos solo se notifican ofertas remotas.\n";
      y += "  ubicacion:\n";
      y += lista("generales", f.ubicacion.generales, 4);
      y += lista("zonas", f.ubicacion.zonas, 4);
      y += "    # Ofertas que dicen solo el país y no aclaran modalidad: se notifican igual\n";
      y += lista("solo_pais", f.ubicacion.solo_pais, 4);
      y += "    # Ubicaciones vagas: se notifican marcadas \"zona a confirmar\"\n";
      y += lista("a_confirmar", f.ubicacion.a_confirmar, 4);
    }
    return y;
  }

  function avisos(c) {
    const a = [];
    const validas = c.busquedas.filter((b) => b.terminos.length);
    if (!validas.length) a.push("Agregá al menos una búsqueda con algún puesto.");
    if (validas.length > 6) a.push("Más de 6 búsquedas aumenta el riesgo de que LinkedIn limite los pedidos. Conviene agrupar puestos en una misma búsqueda.");
    if (c.filtrar_ubicacion && !c.lugares.length)
      a.push("No elegiste lugares: solo te van a llegar ofertas remotas.");
    return a;
  }

  // "https://github.com/usuario/repo(.git)"  o  "usuario/repo"  ->  "usuario/repo"
  function parseRepo(texto) {
    const t = String(texto || "").trim().replace(/\.git$/, "").replace(/\/+$/, "");
    const m = t.match(/github\.com\/([^/\s]+)\/([^/\s#?]+)/i) || t.match(/^([\w.-]+)\/([\w.-]+)$/);
    return m ? `${m[1]}/${m[2]}` : "";
  }

  const api = {
    CABA, PRESETS, NIVELES, norm, parseKeywords, buildKeywords, configVacia,
    desdeObjeto, aObjeto, aYaml, avisos, parseRepo,
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Buscalin = api;
})(this);
