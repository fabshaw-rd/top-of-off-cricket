"""The same 468 face points on pictures of both heads, by MediaPipe 0.10.21 (its models come with it; needs Python 3.12): lm_*.png -> lm.npz, then marks.py puts them back on the surfaces"""
import cv2, mediapipe as mp, numpy as np, glob, sys
fm=mp.solutions.face_mesh.FaceMesh(static_image_mode=True,refine_landmarks=True,max_num_faces=1,min_detection_confidence=0.2); out={}
for f in sorted(glob.glob('lm_*.png')):
    im=cv2.imread(f); im=cv2.copyMakeBorder(im,200,200,200,200,cv2.BORDER_CONSTANT,value=(60,50,40)); r=fm.process(cv2.cvtColor(im,cv2.COLOR_BGR2RGB)); 
    if not r.multi_face_landmarks: print(f,'none'); continue
    p=np.array([[l.x*im.shape[1]-200,l.y*im.shape[0]-200,l.z*im.shape[1]] for l in r.multi_face_landmarks[0].landmark]); out[f]=p
    for q in p: cv2.circle(im,(int(q[0]+200),int(q[1]+200)),1,(0,255,0),-1)
    cv2.imwrite(f.replace('lm_','dr_').replace('.png','.jpg'),im)
np.savez('lm.npz',**out); print(len(out))
