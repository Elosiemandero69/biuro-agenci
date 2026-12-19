; Przy aktualizacji i odinstalowaniu usuwamy pliki programu, ale NIE folder "pliki"
; (tam agenci zapisują stan pracy). Domyślnie electron-builder usuwa cały folder instalacji.
!macro customRemoveFiles
  SetOutPath $TEMP
  FindFirst $R8 $R9 "$INSTDIR\*"
  ${DoWhile} $R9 != ""
    ${If} $R9 != "."
    ${AndIf} $R9 != ".."
    ${AndIf} $R9 != "pliki"
      ${If} ${FileExists} "$INSTDIR\$R9\*.*"
        RMDir /r "$INSTDIR\$R9"
      ${Else}
        Delete "$INSTDIR\$R9"
      ${EndIf}
    ${EndIf}
    FindNext $R8 $R9
  ${Loop}
  FindClose $R8
  ; Usuwa folder instalacji tylko wtedy, gdy jest pusty.
  RMDir $INSTDIR
!macroend
