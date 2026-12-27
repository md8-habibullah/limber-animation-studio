/* How programs name a body's bones. A bone is followed by what hangs from it, and | starts again from a bone above. */
export const SKELETONS = {
  biped: "Bip01>Bip01 Pelvis>Bip01 Spine>Bip01 Spine1>Bip01 Neck>Bip01 Head|Bip01 Neck>Bip01 L Clavicle>Bip01 L UpperArm>Bip01 L Forearm>Bip01 L Hand>Bip01 L Finger0>Bip01 L Finger01|Bip01 L Hand>Bip01 L Finger1>Bip01 L Finger11>Bip01 L Finger12|Bip01 Neck>Bip01 R Clavicle>Bip01 R UpperArm>Bip01 R Forearm>Bip01 R Hand|Bip01 Pelvis>Bip01 L Thigh>Bip01 L Calf>Bip01 L Foot>Bip01 L Toe0|Bip01 Pelvis>Bip01 R Thigh>Bip01 R Calf>Bip01 R Foot>Bip01 R Toe0",
  ue5: "root>pelvis>spine_01>spine_02>spine_03>spine_04>spine_05>neck_01>neck_02>head|spine_05>clavicle_l>upperarm_l>upperarm_twist_01_l|upperarm_l>lowerarm_l>lowerarm_twist_01_l|lowerarm_l>hand_l>index_metacarpal_l>index_01_l>index_02_l>index_03_l|hand_l>thumb_01_l>thumb_02_l>thumb_03_l|spine_05>clavicle_r>upperarm_r>lowerarm_r>hand_r|pelvis>thigh_l>thigh_twist_01_l|thigh_l>calf_l>foot_l>ball_l|pelvis>thigh_r>calf_r>foot_r>ball_r|root>ik_foot_root>ik_foot_l|root>ik_hand_root>ik_hand_gun>ik_hand_l",
  cc: "CC_Base_BoneRoot>CC_Base_Hip>CC_Base_Pelvis>CC_Base_L_Thigh>CC_Base_L_Calf>CC_Base_L_Foot>CC_Base_L_ToeBase|CC_Base_L_Thigh>CC_Base_L_ThighTwist01|CC_Base_Pelvis>CC_Base_R_Thigh>CC_Base_R_Calf>CC_Base_R_Foot>CC_Base_R_ToeBase|CC_Base_Hip>CC_Base_Waist>CC_Base_Spine01>CC_Base_Spine02>CC_Base_NeckTwist01>CC_Base_NeckTwist02>CC_Base_Head|CC_Base_Spine02>CC_Base_L_Clavicle>CC_Base_L_Upperarm>CC_Base_L_Forearm>CC_Base_L_Hand>CC_Base_L_Mid1>CC_Base_L_Mid2>CC_Base_L_Mid3|CC_Base_Spine02>CC_Base_R_Clavicle>CC_Base_R_Upperarm>CC_Base_R_Forearm>CC_Base_R_Hand",
  bvh: "Hips>LeftHip>LeftKnee>LeftAnkle>LeftToe|Hips>RightHip>RightKnee>RightAnkle>RightToe|Hips>Chest>Chest2>LeftCollar>LeftShoulder>LeftElbow>LeftWrist|Chest2>RightCollar>RightShoulder>RightElbow>RightWrist|Chest2>Neck>Head",
  cmu: "Hips>LHipJoint>LeftUpLeg>LeftLeg>LeftFoot>LeftToeBase|Hips>RHipJoint>RightUpLeg>RightLeg>RightFoot>RightToeBase|Hips>LowerBack>Spine>Spine1>Neck>Neck1>Head|Spine1>LeftShoulder>LeftArm>LeftForeArm>LeftHand>LeftFingerBase>LeftHandIndex1|LeftHand>LThumb|Spine1>RightShoulder>RightArm>RightForeArm>RightHand",
  smpl: "Pelvis>L_Hip>L_Knee>L_Ankle>L_Foot|Pelvis>R_Hip>R_Knee>R_Ankle>R_Foot|Pelvis>Spine1>Spine2>Spine3>Neck>Head|Spine3>L_Collar>L_Shoulder>L_Elbow>L_Wrist>L_Hand|Spine3>R_Collar>R_Shoulder>R_Elbow>R_Wrist>R_Hand",
  daz: "hip>pelvis>lThighBend>lThighTwist>lShin>lFoot>lMetatarsals>lToe|pelvis>rThighBend>rThighTwist>rShin>rFoot>rMetatarsals>rToe|hip>abdomenLower>abdomenUpper>chestLower>chestUpper>neckLower>neckUpper>head|chestUpper>lCollar>lShldrBend>lShldrTwist>lForearmBend>lForearmTwist>lHand>lCarpal1>lIndex1>lIndex2>lIndex3|lHand>lThumb1>lThumb2>lThumb3|chestUpper>rCollar>rShldrBend>rShldrTwist>rForearmBend>rForearmTwist>rHand",
  arp: "root.x>spine_01.x>spine_02.x>neck.x>head.x|spine_02.x>shoulder.l>arm_stretch.l>forearm_stretch.l>hand.l|spine_02.x>shoulder.r>arm_stretch.r>forearm_stretch.r>hand.r|root.x>thigh_stretch.l>leg_stretch.l>foot.l>toes_01.l|root.x>thigh_stretch.r>leg_stretch.r>foot.r>toes_01.r",
  blenderMeta: "hips>spine>chest>neck>head|chest>shoulderL>upper_armL>forearmL>handL>f_index01L>f_index02L>f_index03L|chest>shoulderR>upper_armR>forearmR>handR|hips>thighL>shinL>footL>toeL|hips>thighR>shinR>footR>toeR",
  unity: "Root>Hips>Spine>Chest>UpperChest>Neck>Head|UpperChest>Left_Shoulder>Left_UpperArm>Left_LowerArm>Left_Hand>Left_IndexProximal>Left_IndexIntermediate>Left_IndexDistal|UpperChest>Right_Shoulder>Right_UpperArm>Right_LowerArm>Right_Hand|Hips>Left_UpperLeg>Left_LowerLeg>Left_Foot>Left_Toes|Hips>Right_UpperLeg>Right_LowerLeg>Right_Foot>Right_Toes",
  sketchfab: "_rootJoint>mixamorigHips_02>mixamorigSpine_03>mixamorigSpine1_04>mixamorigNeck_05>mixamorigHead_06|mixamorigSpine1_04>mixamorigLeftShoulder_08>mixamorigLeftArm_09>mixamorigLeftForeArm_010>mixamorigLeftHand_011>mixamorigLeftHandIndex1_012>mixamorigLeftHandIndex2_013>mixamorigLeftHandIndex3_014|mixamorigSpine1_04>mixamorigRightShoulder_032>mixamorigRightArm_033>mixamorigRightForeArm_034>mixamorigRightHand_035|mixamorigHips_02>mixamorigLeftUpLeg_056>mixamorigLeftLeg_057>mixamorigLeftFoot_058>mixamorigLeftToeBase_059|mixamorigHips_02>mixamorigRightUpLeg_061>mixamorigRightLeg_062>mixamorigRightFoot_063>mixamorigRightToeBase_064",
  rokoko: "Hips>Spine1>Spine2>Spine3>Spine4>Neck>Head|Spine4>LeftShoulder>LeftArm>LeftForeArm>LeftHand|Spine4>RightShoulder>RightArm>RightForeArm>RightHand|Hips>LeftThigh>LeftShin>LeftFoot>LeftToe|Hips>RightThigh>RightShin>RightFoot>RightToe",
  source: "ValveBiped.Bip01_Pelvis>ValveBiped.Bip01_Spine>ValveBiped.Bip01_Spine1>ValveBiped.Bip01_Neck1>ValveBiped.Bip01_Head1|ValveBiped.Bip01_Spine1>ValveBiped.Bip01_L_Clavicle>ValveBiped.Bip01_L_UpperArm>ValveBiped.Bip01_L_Forearm>ValveBiped.Bip01_L_Hand>ValveBiped.Bip01_L_Finger1>ValveBiped.Bip01_L_Finger11|ValveBiped.Bip01_Spine1>ValveBiped.Bip01_R_Clavicle>ValveBiped.Bip01_R_UpperArm>ValveBiped.Bip01_R_Forearm>ValveBiped.Bip01_R_Hand|ValveBiped.Bip01_Pelvis>ValveBiped.Bip01_L_Thigh>ValveBiped.Bip01_L_Calf>ValveBiped.Bip01_L_Foot>ValveBiped.Bip01_L_Toe0|ValveBiped.Bip01_Pelvis>ValveBiped.Bip01_R_Thigh>ValveBiped.Bip01_R_Calf>ValveBiped.Bip01_R_Foot",
};

/** The bones of one of them, each after its parent, all on a line so that only their names can tell what they are. */
export function bonesOf(text: string): { name: string; parent: number; restPos: readonly [number, number, number]; restRot: readonly [number, number, number, number] }[] {
  const above = new Map<string, string | null>();
  for (const chain of text.split("|")) {
    let up: string | null = null;
    for (const name of chain.split(">")) {
      if (!above.has(name)) above.set(name, up);
      up = name;
    }
  }
  const order: string[] = [];
  const walk = (name: string) => { order.push(name); for (const [n, up] of above) if (up === name) walk(n); };
  for (const [name, up] of above) if (up === null) walk(name);
  return order.map((name) => ({ name, parent: above.get(name) === null ? -1 : order.indexOf(above.get(name)!), restPos: [0, 0.1, 0], restRot: [0, 0, 0, 1] }));
}
