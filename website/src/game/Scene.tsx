// game/Scene.tsx — the 3D Gate Room stage, built entirely from primitives
// (no external models, no HDRIs, no font fetches): safe on GitHub Pages offline-first.
import { Canvas, useFrame } from "@react-three/fiber";
import { OrbitControls, ContactShadows, Float } from "@react-three/drei";
import { useMemo, useRef } from "react";
import * as THREE from "three";

export type GateState = "idle" | "allowed" | "blocked" | "ask" | "damage";

const STATE_COLOR: Record<GateState, string> = {
  idle: "#0E7490",
  allowed: "#059669",
  blocked: "#DC2626",
  ask: "#D97706",
  damage: "#E11D48",
};

/** The gate itself: two pillars + an arch + a scanning plane between them. */
function Gate({ state }: { state: GateState }) {
  const scan = useRef<THREE.Mesh>(null);
  const color = useMemo(() => new THREE.Color(STATE_COLOR[state]), [state]);

  useFrame(({ clock }) => {
    if (scan.current) {
      const t = clock.getElapsedTime();
      // the scanning plane sweeps up and down between the pillars
      scan.current.position.y = 1.55 + Math.sin(t * 2.2) * 0.55;
      const mat = scan.current.material as THREE.MeshStandardMaterial;
      mat.color.lerp(color, 0.14);
      mat.emissive.lerp(color, 0.14);
    }
  });

  return (
    <group>
      {/* pillars */}
      <mesh position={[-1.25, 1.5, 0]} castShadow>
        <boxGeometry args={[0.34, 3, 0.4]} />
        <meshStandardMaterial color="#334155" roughness={0.4} metalness={0.3} />
      </mesh>
      <mesh position={[1.25, 1.5, 0]} castShadow>
        <boxGeometry args={[0.34, 3, 0.4]} />
        <meshStandardMaterial color="#334155" roughness={0.4} metalness={0.3} />
      </mesh>
      {/* arch */}
      <mesh position={[0, 3.2, 0]} castShadow>
        <boxGeometry args={[2.9, 0.34, 0.44]} />
        <meshStandardMaterial color="#1E293B" roughness={0.4} metalness={0.3} />
      </mesh>
      {/* scanning plane */}
      <mesh ref={scan} position={[0, 1.55, 0]}>
        <planeGeometry args={[2.35, 2.7]} />
        <meshStandardMaterial color="#0E7490" transparent opacity={0.22} emissive="#0E7490" emissiveIntensity={0.5} side={THREE.DoubleSide} />
      </mesh>
      {/* floor strip: the conveyor through the gate */}
      <mesh position={[0, 0.06, 0]} receiveShadow>
        <boxGeometry args={[2.4, 0.12, 14]} />
        <meshStandardMaterial color="#475569" roughness={0.7} />
      </mesh>
    </group>
  );
}

/** The tool-call parcel rolling toward the gate. Animation restarts on runId change. */
function Parcel({ state, runId }: { state: GateState; runId: number }) {
  const g = useRef<THREE.Group>(null);
  const start = useRef<number | null>(null);
  const color = useMemo(() => new THREE.Color(state === "idle" ? "#64748B" : STATE_COLOR[state]), [state]);
  const mat = useRef<THREE.MeshStandardMaterial>(null);

  // reset the animation timer whenever a new run begins
  if (start.current !== null && start.current !== runId) start.current = null;

  useFrame(({ clock }) => {
    if (!g.current) return;
    const t = clock.getElapsedTime();
    if (state === "idle" && start.current === null) start.current = t;

    const IDLE_Z = 4.4;
    let z = IDLE_Z;
    let y = 0.55;

    if (state === "idle") {
      // slow idle approach loop
      const phase = ((t - (start.current ?? t)) * 0.25) % 1;
      z = IDLE_Z - phase * 0.8;
      y = 0.55 + Math.abs(Math.sin(t * 2.5)) * 0.05;
    } else {
      if (start.current === null || start.current !== runId) start.current = t;
      const p = Math.min(1, (t - (start.current ?? t)) * 0.9);
      if (state === "allowed" || state === "damage") {
        z = IDLE_Z - p * 11;                 // pass through the gate toward the vault
        y = 0.55;
      } else if (state === "blocked") {
        z = IDLE_Z - Math.sin(Math.min(Math.PI, p * Math.PI)) * 3.6 + p * 2.6;  // bounce back
        y = 0.55 + Math.sin(p * Math.PI * 3) * 0.18 * (1 - p);
      } else if (state === "ask") {
        z = 0.2;                             // held at the gate, hovering
        y = 0.7 + Math.sin(t * 3) * 0.12;
      }
    }
    g.current.position.z = z;
    g.current.position.y = y;
    g.current.rotation.x = state === "ask" ? 0.1 : t * 0.6;
    if (mat.current) mat.current.color.lerp(color, 0.14);
  });

  return (
    <group ref={g} position={[0, 0.55, 4.4]}>
      <mesh castShadow>
        <boxGeometry args={[0.7, 0.7, 0.7]} />
        <meshStandardMaterial ref={mat} color="#64748B" roughness={0.35} metalness={0.2} />
      </mesh>
      {/* screen face: dark with indicator lights */}
      <mesh position={[0, 0, 0.36]}>
        <planeGeometry args={[0.5, 0.5]} />
        <meshStandardMaterial color="#0F172A" roughness={0.3} />
      </mesh>
      {[-0.12, 0, 0.12].map((x, i) => (
        <mesh key={i} position={[x, 0.08 - i * 0.14, 0.37]}>
          <planeGeometry args={[0.24, 0.07]} />
          <meshStandardMaterial color="#94A3B8" emissive="#E2E8F0" emissiveIntensity={0.6} />
        </mesh>
      ))}
      {/* status halo */}
      <mesh position={[0, 0, 0]}>
        <sphereGeometry args={[0.62, 20, 16]} />
        <meshStandardMaterial
          color={STATE_COLOR[state]}
          transparent
          opacity={state === "idle" ? 0.06 : 0.18}
          emissive={STATE_COLOR[state]}
          emissiveIntensity={state === "idle" ? 0.1 : 0.8}
        />
      </mesh>
    </group>
  );
}

/** The bouncer robot standing beside the gate — arms fold when it blocks. */
function Bouncer({ state }: { state: GateState }) {
  const arms = useRef<THREE.Group>(null);
  const bodyMat = useRef<THREE.MeshStandardMaterial>(null);
  const glow = useRef<THREE.PointLight>(null);
  const color = useMemo(() => new THREE.Color(STATE_COLOR[state]), [state]);

  useFrame(({ clock }) => {
    const t = clock.getElapsedTime();
    if (arms.current) {
      const fold = state === "blocked" || state === "damage" ? 1 : 0;
      arms.current.rotation.x = THREE.MathUtils.lerp(arms.current.rotation.x, fold * 0.9, 0.1);
      arms.current.position.y = 1.15 + Math.sin(t * 1.6) * 0.02;
    }
    if (bodyMat.current) bodyMat.current.color.lerp(color, 0.1);
    if (glow.current) glow.current.color.lerp(color, 0.1);
  });

  return (
    <group position={[-2.6, 0, 1.6]} rotation={[0, 0.6, 0]}>
      {/* torso */}
      <mesh castShadow position={[0, 1.15, 0]}>
        <capsuleGeometry args={[0.42, 0.55, 8, 20]} />
        <meshStandardMaterial ref={bodyMat} color="#0E7490" roughness={0.35} metalness={0.2} />
      </mesh>
      {/* chest badge */}
      <mesh position={[0, 1.3, 0.4]}>
        <boxGeometry args={[0.3, 0.3, 0.06]} />
        <meshStandardMaterial color="#F8FAFC" roughness={0.5} />
      </mesh>
      {/* head */}
      <mesh castShadow position={[0, 1.85, 0]}>
        <sphereGeometry args={[0.3, 28, 20]} />
        <meshStandardMaterial color="#1E293B" roughness={0.3} metalness={0.4} />
      </mesh>
      {/* eyes */}
      <mesh position={[-0.11, 1.9, 0.26]}>
        <sphereGeometry args={[0.05, 14, 10]} />
        <meshStandardMaterial color="#FFFFFF" emissive="#FFFFFF" emissiveIntensity={0.6} />
      </mesh>
      <mesh position={[0.11, 1.9, 0.26]}>
        <sphereGeometry args={[0.05, 14, 10]} />
        <meshStandardMaterial color="#FFFFFF" emissive="#FFFFFF" emissiveIntensity={0.6} />
      </mesh>
      {/* cap */}
      <mesh position={[0, 2.12, 0.05]} rotation={[0.12, 0, 0]}>
        <cylinderGeometry args={[0.3, 0.32, 0.1, 20]} />
        <meshStandardMaterial color="#0F172A" roughness={0.4} />
      </mesh>
      {/* arms group — folds up when blocking */}
      <group ref={arms} position={[0, 1.15, 0]}>
        <mesh position={[-0.5, 0, 0.1]} rotation={[0, 0, 0.5]} castShadow>
          <capsuleGeometry args={[0.075, 0.42, 6, 12]} />
          <meshStandardMaterial color="#475569" roughness={0.4} />
        </mesh>
        <mesh position={[0.5, 0, 0.1]} rotation={[0, 0, -0.5]} castShadow>
          <capsuleGeometry args={[0.075, 0.42, 6, 12]} />
          <meshStandardMaterial color="#475569" roughness={0.4} />
        </mesh>
      </group>
      <pointLight ref={glow} position={[0, 1.3, 1]} intensity={state === "idle" ? 3 : 10} color={STATE_COLOR[state]} distance={6} />
    </group>
  );
}

/** Incoming pressure orbs: proposals arriving while the player thinks. */
function IncomingOrbs({ active }: { active: boolean }) {
  const group = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    if (!group.current) return;
    const t = clock.getElapsedTime();
    group.current.children.forEach((child, i) => {
      const phase = (t * 0.35 + i * 0.4) % 1;
      const x = (i % 2 === 0 ? -1 : 1) * (0.6 + 0.25 * Math.sin(t + i));
      child.position.set(x, 0.9 + Math.sin(t * 2 + i) * 0.15, 8 - phase * 3.4);
      const mat = (child as THREE.Mesh).material as THREE.MeshStandardMaterial;
      mat.opacity = active ? 0.85 - phase * 0.5 : 0.12;
    });
  });
  return (
    <group ref={group}>
      {[0, 1, 2].map((i) => (
        <mesh key={i} position={[0, 1, 8]}>
          <octahedronGeometry args={[0.16, 0]} />
          <meshStandardMaterial color="#7C3AED" transparent emissive="#7C3AED" emissiveIntensity={0.9} />
        </mesh>
      ))}
    </group>
  );
}

function Stage() {
  return (
    <>
      {/* floor */}
      <mesh position={[0, -0.01, 0]} receiveShadow>
        <circleGeometry args={[16, 48]} />
        <meshStandardMaterial color="#E8EEF4" roughness={0.9} />
      </mesh>
      {/* vault door behind the gate */}
      <mesh position={[0, 1.9, -5.4]} castShadow>
        <cylinderGeometry args={[2.1, 2.1, 3.6, 32]} />
        <meshStandardMaterial color="#14532D" roughness={0.5} metalness={0.35} />
      </mesh>
      <mesh position={[0, 1.9, -4.28]}>
        <torusGeometry args={[1.1, 0.12, 14, 40]} />
        <meshStandardMaterial color="#F59E0B" metalness={0.7} roughness={0.25} />
      </mesh>
      {/* side rails */}
      {[-3.4, 3.4].map((x) => (
        <mesh key={x} position={[x, 0.3, 0]} castShadow>
          <boxGeometry args={[0.14, 0.6, 12]} />
          <meshStandardMaterial color="#94A3B8" roughness={0.6} />
        </mesh>
      ))}
    </>
  );
}

export default function Scene({ state, incomingActive, runIdKey = 0 }: { state: GateState; incomingActive: boolean; runIdKey?: number }) {
  return (
    <Canvas
      shadows
      dpr={[1, 2]}
      camera={{ position: [5.4, 3.4, 8.2], fov: 42 }}
      gl={{ antialias: true }}
      style={{ touchAction: "none" }}
    >
      <color attach="background" args={["#EDF3F8"]} />
      <hemisphereLight intensity={0.8} groundColor="#CBD5E1" />
      <directionalLight position={[6, 9, 5]} intensity={1.6} castShadow shadow-mapSize={[1024, 1024]} />
      <directionalLight position={[-7, 4, -5]} intensity={0.5} color="#A5F3FC" />
      <group position={[0, -0.3, 1]}>
        <Stage />
        <Gate state={state} />
        <Bouncer state={state} />
        <Parcel state={state} runId={runIdKey} />
        <IncomingOrbs active={incomingActive} />
        <Float speed={1.4} rotationIntensity={0.3} floatIntensity={0.7}>
          <mesh position={[3.8, 3.6, -2]}>
            <octahedronGeometry args={[0.3, 0]} />
            <meshStandardMaterial color="#0E7490" roughness={0.3} />
          </mesh>
        </Float>
        <ContactShadows position={[0, 0.02, 0]} opacity={0.4} scale={14} blur={2.6} far={6} />
      </group>
      <OrbitControls
        target={[0, 1.2, 0]}
        enablePan={false}
        minDistance={5}
        maxDistance={13}
        minPolarAngle={0.5}
        maxPolarAngle={1.45}
      />
    </Canvas>
  );
}
