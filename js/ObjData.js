// Passage d'un OBJ lu hors du fil principal (ObjWorker.js) à la page (Utils3d.js), sans import : utilisable dans le
// worker, qui ne lit pas la carte d'import de la page. serializeObj : groupe rendu par l'OBJLoader de three.js ->
// données transférables (sommets en tableaux, noms et réglages des matières) ; rebuildObj : le même groupe refait dans
// la page, matières comprises, exactement comme l'OBJLoader le fait avec setMaterials (mêmes tableaux de sommets,
// mêmes groupes, mêmes matières du .mtl). Vérifié par tests/obj-worker.test.js (comparé à l'OBJLoader lui-même)

function serializeObj(group) {
    const transfer = [];
    const objects = group.children.map((object) => {
        const attributes = Object.entries(object.geometry.attributes).map(([name, attribute]) => {
            transfer.push(attribute.array.buffer);
            return { name, array: attribute.array, itemSize: attribute.itemSize };
        });
        const materials = [object.material].flat().map((m) => ({ name: m.name, flatShading: m.flatShading, vertexColors: m.vertexColors }));
        const kind = object.isLineSegments ? 'line' : object.isPoints ? 'points' : 'mesh';
        return { kind, name: object.name, attributes, groups: object.geometry.groups.map((g) => ({ ...g })), materials,
            multi: Array.isArray(object.material) };
    });
    return { objects, materialLibraries: [...(group.materialLibraries ?? [])], transfer };
}

// three : classes de three.js (BufferGeometry, Float32BufferAttribute, Group, Mesh, LineSegments, Points,
// MeshPhongMaterial, LineBasicMaterial, PointsMaterial, Material) ; materials : MTLLoader.MaterialCreator, ou null
function rebuildObj({ objects, materialLibraries }, materials, three) {
    const container = new three.Group();
    container.materialLibraries = [].concat(materialLibraries);
    const defaults = new Map();   // (matières par défaut partagées, comme state.materials de l'OBJLoader)
    for (const object of objects) {
        const isLine = object.kind === 'line', isPoints = object.kind === 'points';
        const geometry = new three.BufferGeometry();
        for (const { name, array, itemSize } of object.attributes) geometry.setAttribute(name, new three.Float32BufferAttribute(array, itemSize));
        const hasVertexColors = Boolean(geometry.attributes.color);
        const created = object.materials.map((source) => {
            const hash = `${source.name}_${!source.flatShading}_${hasVertexColors}`;
            let material = defaults.get(hash);
            if (materials !== null) {
                material = materials.create(source.name);
                if (isLine && material && !(material instanceof three.LineBasicMaterial)) {
                    const line = new three.LineBasicMaterial();
                    three.Material.prototype.copy.call(line, material);
                    line.color.copy(material.color);
                    material = line;
                } else if (isPoints && material && !(material instanceof three.PointsMaterial)) {
                    const points = new three.PointsMaterial({ size: 10, sizeAttenuation: false });
                    three.Material.prototype.copy.call(points, material);
                    points.color.copy(material.color);
                    points.map = material.map;
                    material = points;
                }
            }
            if (material === undefined) {
                material = isLine ? new three.LineBasicMaterial() : isPoints ? new three.PointsMaterial({ size: 1, sizeAttenuation: false })
                    : new three.MeshPhongMaterial();
                material.name = source.name;
                material.flatShading = source.flatShading;
                material.vertexColors = hasVertexColors;
                defaults.set(hash, material);
            }
            return material;
        });
        const Kind = isLine ? three.LineSegments : isPoints ? three.Points : three.Mesh;
        let mesh;
        if (object.multi) {
            for (const g of object.groups) geometry.addGroup(g.start, g.count, g.materialIndex);
            mesh = new Kind(geometry, created);
        } else {
            mesh = new Kind(geometry, created[0]);
        }
        mesh.name = object.name;
        container.add(mesh);
    }
    return container;
}

export { serializeObj, rebuildObj };
