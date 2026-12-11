// Diagrama → posições, com o ELK (carregado como script comum em index.html).
let elk = null;

const size = (n, measure) => {
  const { w, h } = measure(n.name || ' ');
  const base = { width: Math.max(96, w + 40), height: Math.max(48, h + 28) };
  if (n.shape === 'db') return { width: base.width, height: base.height + 16 };
  if (n.shape === 'diamond') return { width: base.width * 1.4, height: base.height * 1.6 };
  return base;
};

/** A seta volta por onde outra, mais antiga, já vai? Para o ELK ela vai no mesmo sentido, senão os blocos trocam de lugar. */
const isReturn = (d, e) => d.edges.slice(0, d.edges.indexOf(e)).find((o) => (o.from === e.from && o.to === e.to)
  || (o.from === e.to && o.to === e.from))?.from === e.to && e.from !== e.to;

function build(d, measure) {
  const common = { 'elk.direction': d.dir === 'LR' ? 'RIGHT' : 'DOWN' };
  const children = (parent) => [
    ...d.nodes.filter((n) => n.group === parent).map((n) => ({ id: n.id, ...size(n, measure) })),
    ...d.groups.filter((g) => g.parent === parent).map((g) => ({
      id: g.id,
      children: children(g.id),
      layoutOptions: {
        ...common,
        'elk.padding': '[top=42,left=20,bottom=20,right=20]',
        'elk.nodeSize.constraints': 'MINIMUM_SIZE',
        'elk.nodeSize.minimum': `(${measure(g.name).w + 40},0)`,
      },
    })),
  ];
  return {
    id: '(raiz)',
    layoutOptions: {
      ...common,
      'elk.algorithm': 'layered',
      'elk.hierarchyHandling': 'INCLUDE_CHILDREN',
      'elk.edgeRouting': 'ORTHOGONAL',
      'elk.spacing.nodeNode': '36',
      'elk.spacing.edgeNode': '20',
      'elk.spacing.componentComponent': '50',
      'elk.layered.spacing.nodeNodeBetweenLayers': '70',
      'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES', // mexe o mínimo ao criar blocos
      'org.eclipse.elk.json.shapeCoords': 'ROOT',
      'org.eclipse.elk.json.edgeCoords': 'ROOT',
    },
    children: children(null),
    edges: d.edges.map((e) => {
      const { w, h } = measure(e.label || ' ');
      return {
        id: e.id, sources: [isReturn(d, e) ? e.to : e.from], targets: [isReturn(d, e) ? e.from : e.to],
        labels: e.label ? [{ text: e.label, width: w + 12, height: h, layoutOptions: { 'elk.edgeLabels.placement': 'CENTER' } }] : [],
      };
    }),
  };
}

/** → { pos: { [id]: {x,y,w,h} }, edges: [{ id, points, label: {x,y}|null }], w, h } */
export async function layout(d, measure) {
  if (!d.nodes.length) return { pos: {}, edges: [], w: 0, h: 0 };
  elk ??= new globalThis.ELK();
  const r = await elk.layout(build(d, measure));
  const pos = {};
  const collect = (list = []) => list.forEach((c) => {
    pos[c.id] = { x: c.x, y: c.y, w: c.width, h: c.height };
    collect(c.children);
  });
  collect(r.children);
  const edges = (r.edges ?? []).flatMap((e) => (e.sections ?? []).map((s) => {
    const l = e.labels?.[0], points = [s.startPoint, ...(s.bendPoints ?? []), s.endPoint];
    return {
      id: e.id,
      points: isReturn(d, d.edges.find((x) => x.id === e.id)) ? points.reverse() : points,
      label: l ? { x: l.x + l.width / 2, y: l.y + l.height / 2 } : null,
    };
  }));
  return { pos, edges, w: r.width, h: r.height };
}
