// Clawd pixel crab. Ported from 0DNANCY/agy-claude-style — MIT, Copyright (c) 2026 0DNANCY:
//   crab-assets.js (sprite sheets), mascot-core.js (state machine), pet-eggs.js (interactions & eggs),
//   sidecars/panel/ui/pet-stage.js (stage + bug-catcher mini game) and the crab player in ui-runtime.js.
// The pixel crab sheets are derived from Nwflower/dsh-claude-style (MIT), as credited by agy-claude-style.
globalThis.__ptmodPlus.define('clawd-pet', ctx => {
  const P = 'ptmod-plus-clawd-pet';
  const RUN_SEL = '[data-testid="input-cancel-button"],[data-testid="agent-input-box"] [data-testid="stop-button"],[data-testid="agent-input-box"] [data-testid="cancel-button"]';
  const APPROVAL_SEL = '[data-testid="interaction-takeover-card"],[data-testid="side-question-panel"]';
  const BOX_W = 104;
  const BOX_H = 72;

  // ── crab-assets.js ───────────────────────────────────────────────────────
  // 19 two-layer sprite sheets (body + ink mask, 1px gutter per cell) as inline PNG data URIs.
  const CRAB_FRAME_MS = 80;
  const CRAB_GUTTER = 1;
  const CRAB_SHEETS = {
    "idle": {"frames":24,"box":[24,20,24,16],"still":0},
    "idle-look": {"frames":31,"box":[24,20,24,16],"still":0},
    "idle-wave": {"frames":12,"box":[24,15,24,21],"still":0},
    "idle-laptop": {"frames":43,"box":[14,13,34,23],"still":0},
    "thinking": {"frames":48,"box":[20,0,30,36],"still":24},
    "typing": {"frames":6,"box":[15,22,28,14],"still":0},
    "music": {"frames":16,"box":[19,9,31,27],"still":0},
    "conducting": {"frames":24,"box":[20,12,29,24],"still":0},
    "building": {"frames":6,"box":[15,19,28,17],"still":0},
    "error": {"frames":24,"box":[23,11,26,25],"still":4},
    "happy": {"frames":32,"box":[18,6,34,30],"still":3},
    "notification": {"frames":16,"box":[24,8,24,28],"still":0},
    "compacting": {"frames":20,"box":[21,20,30,16],"still":3},
    "sleeping": {"frames":32,"box":[18,1,31,35],"still":0},
    "waking": {"frames":12,"box":[24,4,24,32],"still":11},
    "poke-left": {"frames":10,"box":[24,20,27,16],"still":0},
    "poke-right": {"frames":10,"box":[21,20,27,16],"still":0},
    "tickle": {"frames":16,"box":[23,18,26,18],"still":0},
    "drag": {"frames":8,"box":[23,12,26,22],"still":0}
  };
  const CRAB_SHEET_URLS = {
    "idle": {
      body: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAANAAAAA2CAYAAAC2uRfrAAABFUlEQVR42u3b0Q2CMBQF0ItxF4dgEEdxBodgAHdgEafRf2KgttGEcs4nMdwfH33QvgSoNny6+LxdXy03vdwfQ8nv5MjZe87JMwTqrRbQOM0Zp3nzJqW/kyOntxwrELS+A7X2hqW9oxw5veVYgeBX70CAAgL7QHLkxD4QaOEABQTtzt98T1/2gMvrtT2mHDl7zbECgRYOFBAAAHESQY4cJxHARGrkyImJVMBEqhw5JlLBRiooILAPFN//5cixDwRaOFBAEBOpJhHlyDGRClo4UEAAAMRJBDly4iQCmEiNicf/5fTGRCr+cAd7IJhElCPHRCrYSAUFBPaBfP+XI8c+EGjhQAFBTKSaRJQjxwoEWjhQQAAc1xu7c9f8EJ7jugAAAABJRU5ErkJggg==",
      ink: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAANAAAAA2CAYAAAC2uRfrAAAAQklEQVR42u3BMQEAAADCoPVPbQo/oAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAADgZa+2AAEeru1rAAAAAElFTkSuQmCC"
    },
    "idle-look": {
      body: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAANAAAABICAYAAACHkXtaAAABWElEQVR42u3d0a2CQBAF0IuxF4ugEEuxBougAHugEavRf0IUd4W4eM6nMd68l4w7MExMgGLd3Iv3y/lR86Gn661b8j45clrPOfgOgXIvC6gfxvTD+PZDlr5Pzvdy/M9+I8cJBLXXQLW94dLeUY6cveU4gWCtayBAAYE5kBw5MQcCLRyggKDe8ZP76dMecPp6aY8pR06rOU4g0MKBAgIAIJ5EkCPHkwjQ4E0Em4hytsxp9W9yAoGNVDlyYiMVDFJBAQHmQHLkmAOBFg4UEBAbqXLk2EgFLRwoIAAA4kkEOXLiSQTwG6m2EeXIGd2FAxupcuTERioYpAIKCMyB5MiJORBo4UABAbGRKkeOjVTQwoECAgAgnkSQI2fDHNdA0NpNBJuIsb25w99jdQKBjVQ5ctbLcQKBQSooIMAcSE7MgZxAoIUDBQSxkWoTUc4/5TiBQAsHCggAyjwBrb6sWuItRtIAAAAASUVORK5CYII=",
      ink: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAANAAAABICAYAAACHkXtaAAAAUUlEQVR42u3BMQEAAADCoPVPbQwfoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA+BupIAAE7cW0UAAAAAElFTkSuQmCC"
    },
    "idle-wave": {
      body: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAANAAAAAuCAYAAABZPJcdAAABKklEQVR42u3c0QnCMBQF0FvpLg7hrzs4gEM4g0M4gDv46xBOo1+CFIRSrTbJOX+KcEnpa9K0vgSYrHMIluN22N1fP6+P5854lj2eldMWplNA8IHeIbAUMR4FVJXST+iWxtOPqei5DlgpOVOvhHLqz+lN3TBTAW1OlyTJdb/NN35Xes7YAjWedsZjFw7y4YPUudegzytDqTnvrmxy5PR2eaDRTQSFQ7yJAJW9TOo5kBw543LMQGAJBwoIUtUu3PC5ynANOPx+6hpTjpxSc8xAYAkHCggAAAAAojNp9CqA2MaGzPgqTylthlp9LR//SLVURFur1tomLS0H90AQba3+1GaotvZZ7oncA0V3HhSQwgH3QKCtlRzMQKCAAAUE0dZKDmYgUECggADgtx5UDZHcztiwGQAAAABJRU5ErkJggg==",
      ink: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAANAAAAAuCAYAAABZPJcdAAAAPElEQVR42u3BMQEAAADCoPVPbQ0PoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAeDJWuAAGY/8TmAAAAAElFTkSuQmCC"
    },
    "idle-laptop": {
      body: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAASAAAACWCAYAAAB+Z1VcAAAFUUlEQVR42u3dMW7cRhQG4LcL3sEu3ekQKtwY0BHSBsghcgYdQoBaHSGAGhU5RDqX9imcismKELXc1ZDzZvh9gBphBf/mkI/kkDsvAgAAAAAAAAAAaN3hI3/8z5+//frI39/cPx1K/mfkaSsPDDYBtSjQ8hxLBLt9eI7bh+din5NnX3lwBQTNX0HVvkWU5/I8hy0vwUpfMsrTVp6188nTXp5jQGXZbvXk2S6PWzCaKVKjv//4Jk8neRQgqj/5WnLAvPWZteY0aubZ2/YZPnIPWfsxoTxt5enxVQCvSnyMOSCgGgWITXmb2vZRgKh+kGU50DIe8HvaPkPJkOP94tzcw/Rza280edrIk+UgMx+0/fbxFIx0O7gCvZ88bsGAMAcEAAAAAAAAkWFReiCsPBnXr8DoMTwQ3gMCulqOY8nfugWzKDmsth7Q958/IiLi7vHl0P13wfR1kkeetk44gw0E6AtWsACOC2KfW7t26eei0ALd8hCW4shTgHqboyi9BnNveRTobfOUPr7W2C5drge0dIfY6swujxOYBfKj/FOwcYOVOhPo/LmPPGuNW+vbJ/P+fG22c0/Bjlt3UyzZ4dEktrM8YRK6ZuO0m/ung506mponM146bFxdgDLuPBYVd4D1+P/Zw/5sUfrEO3RvebIdUNnm6MJ3wQASFyBVHqh6C5Z9zkVfp5x5lv47xitvnmuyjI/id9MZFUz6mgMCUIAAAAAAAAAAAAAAAACi3qL0l35pb/pt2LkFqoGwHMd7/vr966/WFzpfuyDKI488y/IMl4Z4b20PgCj9bfhpBTzXXqd0+x3AchxpZSuI8sgjzwoFyO0XEDUmoU+Lz7lGhFv3FM+Q55KJurXzTB8UfPn02XgZr5TjNbR65WP93tCSmebHa1EBmj5Gq70zZXwVIJtzZ1HjZbwyjNfg7AWE1szRTYsXBdt4sUEBWtoPbLyFK3lpdzovVfvyNdstxt3jyyHbQWW8jFc3V0Bzc1I1C2K2Ap0pj/EyXrHGi4jTqj1Xxae/X2vg5Hm9844/to/xyrp9jpdunOlGeqsSzv1+rW/B185z9/hyOP2xfYyX8bLqBQAAAAAAAAAAAAAAQOiMKo888nSSp4u2PEDoCwawegHSyE0eeeTZvDEhQNRYklUjt9B4z3gZrxqNCdG6yHhhUXqN3MJ4Ga+exsscEJD/Ckgjt9B4D+NVowBp5BYa7xkv46Uzami8Z7yMV0d5jhq5abxnvOSpNV5HjdxC4z3jZbw0JgQAAAAAAAAAAABiD215ICouCjZ+kdSbtmFBMvo82NfuNdXjKolzX1GQZz7PoHFa/3msAIgrIKqd0acFLouxlcu5Rc2Xfi7bFVTpK5Ae8yhAO7mdOHcQt3CQZy2kbHwFlG1nlqfvuZZxO33/+ePV6oVzC2P1dmXWcx6L0ncu21WD9an58BWQRm7RROO90+LT2pjVtHRbTD+31hxLz3kGZy5XPnsuPNmyZdxWa2YaPMaN7hrvRfz/KL+3E8dpYfUiosfwOLPHNS+gXZNvLPKehvXj2HIjt+mq/bTZiE+OvHnSXAFp5NbO7dd7Vxc390+Hc32dxt+P23ntW52l/aamudb697MUoT3kGTRy218eyhbEtQtFz3mOGrnJUysPHFtsVPbl0+dXPxq5zc+PvTVPprEcAAAAAAAAAAAAALHrxoT6KLWVB8JyHAAFC9Dtw/N/K+CX+Jw8oAABhDmgSsuOXpovWx6IntaELn2AZWsdC7gFAxQggMgzB5R9jsN7QBD9zgHNLT7tAAPcggEKEMBmrZn1UWorD7gCAhQgmwBQgAAAtvIvwccHNfoTUiQAAAAASUVORK5CYII=",
      ink: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAASAAAACWCAYAAAB+Z1VcAAAB/ElEQVR42u3dba7CIBAF0Itx/1vGBWg01SAfc07y/hOmHYH29SYAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAPxfNx74zs0UABoQoAEBaEC5dObh3AM2dHf4O2wszXjgvXZA03FjgRWQ5gnUWwFpSAAAeCJJPIan7r+kaEJoQHhNAg2IeKABLhpWWfm47rACYtiPmgYDwNpndFZAuMHMkQYEmtCU819zBIe/GLnyC5peHoUiN9iqN/u0cXlaQaWtWDOey9vVoWPUgKh+HtSMBwAAAAAAAAAAAAAAAAAAAAAAAACAiFRBvdQrf80F6yZpqxtMvdQrpwUTdsFpLmr1Ui+5RZHrpF7qVXFMJslFrV7qNTWYUHCaoDv1Uq+pwYSC0wTdqZd6AQAAAAAAAAAAAAAAAAAAAAAAAAAQn/REvcjpwYSC3GReqVfqJKOapAjeUy/1klkUGUrqpV5F62WSXNTqpV6CCSPITfCeep09nibILYL31Mv8qBcAAAAAAAAAAAAAAAAAAABAfIwLKJL8oPmQTx+lRxMa2Xh83Apsa4wNuWDk2PgZ2D4XTIbSOU2ov/iDpz35Snt1yQG/NUnnLThTiAwlQBPShGD1LZggt3O2Y7B1A3K+EectAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACwlgcNBdChiX3fYwAAAABJRU5ErkJggg=="
    },
    "thinking": {
      body: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAQAAAADkCAYAAAB30PpGAAAHA0lEQVR42u3dMY7bOBgG0F8D3yEp000zN3DhxsA2029rwIfYM8whDGwzxRzBgJstfIjtUiancCpnDe3YlixKlMT3qkQj+BMpiSYpwYwAAAAAAAAAAAAAAAAAAAAAAAAAMqo+2/jvX3+eLv///PZRDXlQ8vPlK3t633/+iIiIP/7+pxpb/kIbSJ8XZdOLf6z5c7fo8ySkqnz5efOZr6cmOy13h1juDsn2a0t+3nwKawCe3z6qocd+8seRr+xllb3REOC4XUfK/dqSnzf/3LtoktF0P/njyK+GGINGRHz78vXhmV35+fJTTcI9egw581PNyj96DEPkPwVgDgDQAADhPYCkcj+Hlp//PQB1MM460AMAQwBAAwCYA4gbbypF/Pd8sv4cs759v1mdUr8pJX/Y/Oe3j6r+uW3zu4x9c+Zfy5tTvh4AGAIAGgAAAAAAAAAAAAAAAAAAAAAAAAAAAKB3VR/rkceV9cmb/D56/RjarGWfQun5pddBafW/GHsL1bVRatP4yCesDARpGqFUjU/u/DnXvwYACu6BPdXHGjnGPGM6htLzS6+D0uq/8cpAy90hlrtDsv3aki8/Z35ufZW/6rP7U+8GRUR8+/K11exmqi7YI9ny04xBu2Tnzj9nn2+q43Z99wa83G/s9W8OABq4d+O33c/ioIAGAIgy3gPI+Sgk92OYkvNLr/sx178eABgCABoAwBxA1J4Xnp9DXvt/1J5XnrfvN6tT1/HP89tHJT9ffpPr4V5+JHxDbuj8ude/HgAYAgAaAAAAAAAAAAAAAAAAAAAAAAAAAABgKJUqgPGpLwnedkn1uv1mdfpsifDFEOG5Cz+1fHUgP+a4OCiQpkFq6vvPH90bgK7hXVdGKT1fHcjP3gNY7g4REXHcrpPs11bp+epgHOcg9Rg8Gi4Dlqr89dxF0/AhlZ6vDsaZn7MBWu4Ovz/v8t/39nt/fUnTA2hamL5a3dLz1UHe/L5uwEcaolvlu/zbcbu+OwSphpqAaNP9ka8O5A8zB+EpAGQYWoTHgFCOsT4FsDowFGxRQutXer46GO83sB4AoAEATAIC0fy9gPpThfr2/WZ1StYApA7PXfip5asD+YYAgAYAMAcARb5BeO2Nwvp2jz8BAAAAAAAAAAAAAAAAAAAAAGAKqqarkXZd1HC/WZ26rpDLcJz/8JuALkDlV34NQLL10Uv+Bpxbj8D5n0f+wgWo/MqvBxD3VkCJiFjuDhERcdyub37orf2m+k3a9QKc2s8zO//jOv995TfuASx3h98n9PLf9/Z7f31xAT4wBh1b+Z3/x47h0fIPlb945ETcCr/823G7TtYCzuUCnEr5nf//lzt3DyyGfAxYSheoaW6KC7DLLHSp9T+W8/+osedbGmygb0Dmc/6HfAzZd74GIPMabxBeBJo/izQSlgcH9ABAD3AU+XoAoAcQjR5FXE5gfbbt2vb9ZnXab1Yn4+CY9Gu4zr8hQIztscy9C3C/WZ1ixo+llL+s8psDcAFS8PlPnW8OAPQA+n15xdiv7JeXnP8ZDgGuXRR9velW/9ym+XO5+MZWfucfAAAAAAAAAAAAAAAAAAAAAAAAoDO/lwYx3sVYItFvLbZeHjz1AeSuAPnTKfuQN8CY6yAsDAJ81iA19f3njzQNQNcD6PrzzPLz5s/1Bii9/lv3AJa7Q0REHLfrRvu9v74kPWD5w+c/evGnvgnalv3efkNqOwSpLwGWqvz13EWbA4iMa7DJz5895A3YV/mbjuX7ugG7NH7nz7v897397n0BtO4BNC3Ueb9UXTD548gvVV834CMN0a1r4PJvx+36bu+rGnIM1qYLJH88+efsR78BUx7DVOdgcp//a+X3FIDeeh8Mt3ZieAwI4zXWpwBPTg2E5cHn3gLKz/8NZKluPQBAAwCYBASiy3sB9acK9e37zeqUtAFIfQDyx5///PZR1T+3bX6q8X/p598QANAAAOYAoMg3CK+9UVjf7tErAAAAAAAAAAAAAAAAAAAAAABMQdV0NdKuixruN6tTl9VRgSjnNwE1QDCiBiDF+uhTkroBmlJ+yWUvLX8x1Rty7g0QZO0B1FdAiYhY7g4REXHcrm9+6K39ptr17toAdf155pz5JZd97vmNewDL3eH3DX3573v7vb++RIolmKbeAOWeg+iSn6Leu5DfX/7ikRvxVsDl347bdbJWcC4N0BTyP8uOjAtgyi94ZaBSG6Ax5TdtSFJ/88nvP78yDhpuErLLECBnfslln3u+tQEzr/FWWj7hRaAS5V6k0SKRhOXBAT0A9H7k6wGAHkA0n4W8nED6bNu17fvN6rTfrE7GoWAIECnfC7jXAO03q5PTDOYAZtEA5cwvuexzzTcHAHoA/b48YuwPMxsCXGsU+nrTrP65TfM1PgDwiV9RqaPvuA6c2gAAAABJRU5ErkJggg==",
      ink: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAQAAAADkCAYAAAB30PpGAAAEtklEQVR42u3d0XLcKgwAUMj4/39Z97l3ko29G5BsnfPUdNoKBMiYTcMYAAAAAAAAAAAAAAAAwC3MH34/Tv65VcTPi6/vfefdtw0J8VvF1/dGff+yCYK+jgvbkZG8HRJf3/VdMsTXd333CgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAADjfrcDA6PM7UBTAeCRE7Bo/Ap9ny++hq1300Wj+FX6nt2O9gsgEpOeGT97AmbGr7D4Ymy8MPSw1sttv6ps/7K3nHM4GxtZtwOHq8khrfjELw+FlG1QhW2o91856JD/ba+B8+Q2tMJW3Am4HHTK/xbHi45HgYGP5MHv+urTOQcV8z+zFt8oUADElwP5H3sPAYEGDltQ8eVA/iVAfDlomH+vAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAw3IMOo9ylnbGgDVf+zbB+eeR11YnXdp/t24p7+678m1vvLswe9IptiKbxd9xY81P/YnE7zi6qWLQIs+OnDvrd2rC7HTvjx4uc73gCXx33rAKwqg1RZS5EgQVYuQ2r2hE/TMYd8ePignhSASi3AHfFP0b9Q8JZ4GBnboo/v/l1l8Oe+WIM5jc5iT/OiwO1hKp/5um368l75emzsw3ZrwBVXsUqnQdVeSWNp7x/x4dbwdVJ3XUIF8nxqy++ap+IPD7+rkH/bdHvaoPJzfCNQM/55gp4ymv4knVxZAZ/ESOSC1UUKJTdc2AO/HsovMTXL8Ezn8bd48uB+MsdA7jbp3FbCkA8vfPF48tB7/hz0fc7GABFQHzxfz8DAIZP6gAAAAAAAAAAAAAAAAAAAAAAAAAAhksfW/wkZPMnIX6VyRcj5+LSNtc+/3FOo9DEd234m/Gv/uUVCb/ShhXXhr+TwL+8tjs7/ju53HmF/B3akFUEPo6fvfiutCEWF4H4YKHEzeN/Ouk6tqHSWIxPdwGRnPArbag4+Xe1IwpMvErjMBSA9+Ifb95Asuq2krvdgjKHW2MYbivNrrhRJBfRKL4zgAccAs43A80XX2d0eBYpiLNZ/IrjMAs8IOdd4s+bJxwAGH98iBQOnIbzHuP/aMfJAhEmYMv+G//mBaDKDiUswNY71HDAuyb+4T+GWIDGv+z4L49/nAw+TcB2/Tf+XgHKVN9pAbZ++nYtQAqgQbALEh8DgAIAAAAAAAAAAAAAAAAAAAAAAAAAAADDD7Pkm0GP5MGv0AaLXjFoP/jRtA3/L0LRML4dSNNkZy7AKFIEInkyhsVAx61fpTZkLcLM+DHynsgxcncF2fEVgOJt2F0AbIlxBlCkDV4BnAGM6jewrkh6hRtdq9wqO5vE/+km3643HIMdIQAATz4DAG50jnM4yBK/YN+N/78xl52nfJ1oQOYuQfy8+Nl9N/4bHHZa0PeTlKP4Rzni9/4Yr3P+Z5XvobAIFQH5f2j8rwEMn9QBAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAADj46uHwzXF8GzHyQIRCW1TgCC5AFTZoXQsQJnxO/e9VfzjYkO6viJFw/id+94m/nGyAVnb7+4FCNq+AihAufE79138QkwEfRd/ka+bf1QJAAAAAAAAAAAAAAAAAAAAAAAAAHf1H6QkiLniHO3XAAAAAElFTkSuQmCC"
    },
    "typing": {
      body: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAPAAAAAQCAYAAAAoEfIQAAABGElEQVR42u2aMQ6CMBSGW+MddHTjEAwuJhzB1cRDcAYOQcLKEUxYGDyEm6OeQqcm8BKiBdqK/b6kQynNT//0vZamSgHAYtG2HW758WXz/v356NWzqtVjPhRddF3oLp0VOQyAAAaAJQRwWjYqLZvR7WNBF10XuqzAABCMtW2H6/kwqV05OtiYS/dy2vc0d5utt/His3+fowhg2xNCcB9IAF8FsMyUMfBpNXABPgP/wACswL9DUtSa7SU+w8QA7t568bXtCbWlzKpWh5rE+AyzB7C8omZMN1lb1uV7pv9cE+VfdfE5rG50/8Ayew5lU/l8quE+dJOi1qbEMF58jiiAZUaU9aHntpfNs6rV3eJLN9R48TmMLgBAMN646VH1Y0D38gAAAABJRU5ErkJggg==",
      ink: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAPAAAAAQCAYAAAAoEfIQAAAAbElEQVR42u3YQQqAMAwEwMT//zkevQpqU9uZDxSWLCyNAAAAAAAAAGBFJQI58z9H83HVhkWSM68XOB3XEHLm87Brgzc735UzjkuJ5cw16e7OnhwwtbJp4mXMMy/lzKMCz/bBk4u+K2elBnZ1As1fL+PQKo8IAAAAAElFTkSuQmCC"
    },
    "music": {
      body: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAQgAAAA6CAYAAABMM8ftAAACAElEQVR42u3dsU3DQBQG4D/IO0BJxxAUNEiMQIvEEMzAEEi0jIBEQ8EQdJQwRShQUARJCM45d3G+r0rhxC/23XN8jvQnAAAAAAAAAAAAAAAArGuy7oavN5fTPjt4+3hPklzcP082LbaFGvjyeHU2TZLjw6Ne7z+5fZiMoYax60pPxpJaqEGj/L3P2efUPPa1ati3RtnpkdsfUPMnssZVrHQNp3dPSZKX6/Mi2+1qDSWafY3xsKqGzkBg0/MxO8bzr//abmw1jHV+/KtBrPuFFm1X6qrVQg0a5eLjvGofC7YrduVsoYa+TarkeRmihsnQ6wDz94p9J2fNGkqtg+x6DfO1LPucTexKDcvWQcZaQ7fuxjUXDFuoYajvtGs1zN4zWxirWXfNGvZlPFik3LIWHrV63KsxNPcUw8RgDL+g4n8QrBpENW5zWqiBxeeixm3ONms4cMoBDQIY/hbj5xOFZT9/h1xpbqEG+p2LIW6PWqhBg0CjZO8apVsMQIMAAAAAAAAAAAAAAAAAAIjw3gjvjfDeCO+N8F7hvRHeG+G9wnsR3huZrcJ7DYQI7xXeK7w3wns1SuG9wnuF9wrvFd4rvFd4r+i5CO81HoT3RnhvZJRqDMJ7TQwTI/4HEcE5wnsR3iu8F4jgHEB4r0xKmZQR3msNwsTQKI0H4b2ANQgAgG+fNBMcUhzlB04AAAAASUVORK5CYII=",
      ink: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAQgAAAA6CAYAAABMM8ftAAABg0lEQVR42u3dUa6DIBAF0IG4/y3TFZhqBBnknN+Xl05gQKqpNwLgRJn0uU0NkF/dcHMKGwPk1tRgLBbr1zZ5nKbUUM09FoYTb6YNYpUr5huN2RaowVfBjcfCCWLuZJQLn7FDDe4XJXXYhV01cI/ICQILg24bxO7NYXFw5yvYZ2s4XmrakmDhOKb3H6/Rc1H0Q74maCd/aw8G9e7/ZqjBRjluPHvNhX5IUsPTR209HtVlqCE61BAfqEE/bNIPblLOWVyr18Am/WCDAJwggBj2FOPpjYweN0Iy1IB+AAAAAAAAAAAAAAAAAACA6P+zXYnbECneTpVm/VUhMcj/lP95VkOVJDXlnY1XGrJtsij0XOKx8Mo5jWA8nF7j3zspJUnNqaMkrgFJblPCe13ZLVoRh2iKwYEtq9dgLOI7b7UGpzUTNDz/r3WYlAw1IJPSBiGs1cLQD/pBWKuwVv2gH0L0nrBWd+71g/BeIIT3AiG8N4S1hvBe/QAAAAAAAAAAAAAAAEBuPyoLq/pYXvbTAAAAAElFTkSuQmCC"
    },
    "conducting": {
      body: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAPgAAABOCAYAAAANQttjAAACyklEQVR42u3dMW7UQBgG0N+rvQOUdNtwgxRpItHQ00bKITjDHiISDcUeIVIaihyCjhJOsalWAgc2Hu+MB8+8V0G0yrfOemyP7fUXAQAAACxhGP/g++dPx9//v9sfhqXeTM3s3pedNm38CcAAB1Zo609Ar1OTHrJfDPBT0OkNjN9Iqh+/fkZExIcv315dgJrZf8tfUs1s7MHt2QpuWGTLLpVtgJPdw+318d2bt1UOfWX/mT35JNvV/WNc3T9me10K2WWzd/vDMF4ZZbeRvZ26oj3d3bz499zXpa7ka8v++vG97BVmRw83uuSaG4znCBERqYcvNbNzzIvm5sqWnSvbHJwofWVAdr1sA5zsLjmbLDtvtjvZIFwHt2W1zIR70QEDHDDAgbJz8N3+MJyu0Y2/EDE+JT/++cPt9fGS+WDN7HNfBJmaHQW+hCJbdkq2PTg4RAcMcAAAAAAAAAAAiErPZCM0m8hebbY72cAe3J4tGm7ZyFWXJPv/y96WCp6z8DWza/eCtdRJpl0k1tds0ivNJrKj9WaT0y+NiFcbQ6a+LnVFr5Xd60ZNq0ob2cPUQ8W5gyyl9aFmdol5UUrTRc1s7SLRT7PJv3qqp+4VL9l71szWD65dJHpqNul5ZTfQw/PgQ7MJEJpNNJuEZhPCM9kAAxwwwAHNJlo2ZIdmE8AhOmCAAwAAAABArPGhi70+xrb3ZSdcJgMMcMAAB6oVH/T6QPpzN/ovORc3ByfW9ESX0GyymmyfdzuftwFupS7SJhMx/zHZSz0yOnd+SrPJUtkbDR+yaffz3qS0Ljzd3Zz9xVNfN6fxoUa2Fd2GLVpvF730UOKS1oea2b20bGiyabvJxhy8c6XbZM6t5DWzS5ZMTNmQL5VtgFNkhUs5o1wzO2f+nLPopbPd6ALhOriWD8tMuFUVMMABAxzQbKLZJF+2z1uzCeAQHTDAAYB0z2IT9scyFFjwAAAAAElFTkSuQmCC",
      ink: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAPgAAABOCAYAAAANQttjAAAAo0lEQVR42u3csQ0AMQgAsdt/aZgiTbAXQEjcF1+kgO/N0dnXd0fkIhc5Ihe5yAEfc7PBsZsNjt1sAAAAAAAAAAAAAAAAAAAAAAAAAAAAAMh76GbnPXQcu9ng2M22rN3BodsdkYtc5AAAAAAAAAAAAAAAAAAAAABAXjOxOzh0kSNykYscAAAA8L/B7uDQ7Y7IRS5yAAAAAAAAAAAAAAAAAAAA3lplfUe5Pt/2RwAAAABJRU5ErkJggg=="
    },
    "building": {
      body: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAPAAAAATCAYAAACuhYC+AAABKElEQVR42u2auw3CMBCGbcQOUNJliBQ0SBmBFokhmCFDREqbEZDSpGAIOkqYAipLiaUIOQ+fkvs+KYUdW398lzs/ZGMAAAAAAAAAdGBDOzxv529I+9fn3SlnZWOHfCi66M6hu3Q25DAAAhgAlhDAaVGbtKgHvx8KuujOocsMDABibEM7PK6nUe/NTAcbU+neL8eO5mG3X/V4pfwraWd1ARx6QgjLAv+uOID9TKmBf7PBmpD0ryY7swcGgPF74JgkeWU1LfO0jRciBXD71kusZY/U0i4rGysRPJJLWQn/StlZXQD7V9Sc0d1s4Zf9dq7/VD8outPq4l+le2A/e/ZlU79+rMFj6CZ5Zd2jYbzYWVEA+xnRL/fVh142z8rGtp9YuoxXly4AgBg/qXNR9fkdSJ8AAAAASUVORK5CYII=",
      ink: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAPAAAAATCAYAAACuhYC+AAAAjklEQVR42u3bQQ7DIBADQOj//+z+oVVJWc/ckSU2TnKAtYBr7S/W5mCWXLm/zr3S69Amf7pGrtwTuTVf4MiVOygXAAAAAAAAJostMF/W1SexUvRgpbBI8eKYW+CtxKNztxL3/GqlILMxt22+SqxMSqzE68rLDHngsHgeOpDelts2X7eRhj9Yjblt8wX4P29Y2kfb/t4nFwAAAABJRU5ErkJggg=="
    },
    "error": {
      body: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAOAAAABRCAYAAADLu6oxAAABpElEQVR42u3cwW3CQBAF0I9FLymCKz2kAIqghhRBAemBK0WkmuTEAaSAkYk9ZN67IBHjjzJarRd7JwEAAAAAAAAAgP9g9dsfvvbv31NO/PbxuRp77JxZXTLV7zUyh1sf2ByOF6/POnbprC6Z6lc/8+YAPO222RyOOe22d8MeOXbprC6Z6lc/8+4MeD7JmNE+9tils7pkql/9TGtAa0D1q7oGBP6WAQgpcBti6vT6yPQ7Z1aXTPV7zUwzILgEBQMQ8Cian7HdhuiTuR77oXP49Umu35/yJefM6pKpfrUzXYKCNSAYgAAAAAAAAAAAAADEfsDEfjL7AdVPa/poTa9+0Zo+WptrTa9+WtNrTa9+WtNbQ1gDqp8NuRA74iFuQ2htHq3p1U9renAJChiA4FE0P2PHbQj/S63ptTbXmj5a0wPWgGAAAgAAAAAAAAAAABD7AeXJ65w3VGr9LU9et7yhUutvefK65Q2VWn/Lk9ctzxpQnryqa0AgdsRDtKbPU1t/y5MnzwwILkHBAAQ8iiZPXqe8dbXW3/LkdcpzCQrWgGAAAkAfP0NP6Bflg/QOAAAAAElFTkSuQmCC",
      ink: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAOAAAABRCAYAAADLu6oxAAAAnElEQVR42u3csQ0AIRADwRX99wwJTRzMSB9b4uXEwRUwzr7fa1m/ZL7+/8ZYngAUEBQQADDCGGGMMAAAAAAAAAAAAAAAAAAAAAAAAOQqWq6iycphXkABQQEBICOMQcSbGmEAAAAAAAAAAAAAAAAAAAAAAADog6to8uTlMC+ggKCAAJARRp68jDAAAAAAAAAAAAAAAAAAAAAAAIx3AG4fR8ti5CwUAAAAAElFTkSuQmCC"
    },
    "happy": {
      body: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAASAAAACACAYAAACr6LTaAAAFF0lEQVR42u3dzY3iQBCG4cLaXDaIuZIDARAEMWwQE8DmsFeCIBr2BLIQeJCNXeX2854AtexSq36+Nl3uCAAAAAAAAAAAZmJnCtrhcjpc+99///m7q3Q94JFfpkDAmx9k0ZkCABSQigr+IwFhvdwC4DEwPnVdQAIS8KMrtPmBBLQhiQ/zg4YSkIo6jq/vfxERcT7uPzKOYqXIFklA1R/aVa2olQL+6/vf/fr9z2PHtTQ/2f5TLb4y7LEEazDg+5W+f92hezwbN0dlr5gQETV3Qs9dIcY6+KNdUytqlYe+nw549tT2n2rxlWFP14riOB/3dweZMg7bVKz8p3AvGMXBHva0r8gy7OlUDIAiy7Jnp4Kxhz3sybJHMyqA0A0PIGxERLTU9tCXwc9+Gxp7OR2udvlCAhLw5kdCtAQDAAoohpsMf6qourLBfyQgFGxzCR3eqJ6AVIx1Bvyre2TeW0KsH19z2kMBNRrw5geWYAs78LsOzcHBf8K/YAAAAAAAAAAAAAAAxPbeCY1Y5cmj1c5xA8JOaAFvfhA2IgKggFRUFZVi5T8SEOLDXctVOtkBCWiDAZ/9GhQJERJQosSH+UFDCUhFjdGnW0aMP1qXYqXIUhJQ9Yd2VStqpYC/HZn7+HnsuJbmJ9t/qsVXhj2WYA0GfL/S9687dI9n4+ao7BUTIqLmTuil3jU7NbNOrahVHvo6azzn4XyW/1SLrwx7ulYUx/m4vzvIlHHYpmLlP4V7wSgO9rCnfUWWYU+nYgAUWZY9OxWMPexhT5Y9mlEBhG54AGEjIqKltoe+DH73aN3bb5fT4WqXLyQgAW9+JERLMACggGK4yfCniqorG/xHAkLBNpfQ4Y3qCUjFWGfAv7pH5r0lxPrxNac9FFCjAW9+YAm2sAO/69AcHPwn/AsGAAAAAAAAAAAAAEBs753QiFWePFrtHDcg7IQW8OYHYSMiAApIRVVRKVb+IwEhPty1XKWTHZCANhjw2a9BkRAhASVKfJgfNJSAVNQYfbplxPijdSlWiiwlAVV/aFe1olYK+NuRuY+fx45raX6y/adafGXYYwnWYMD3K33/ukP3eDZujspeMSEiau6EXupds1Mz69SKWuWhr7PGcx7OZ/lPtfjKsKdrRXGcj/u7g0wZh20qVv5TuBeM4mAPe9pXZBn2dCoGQJFl2bNTwdjDHvZk2aMZFUDohgcQNiIiWmp76Mvgd4/Wvf12OR2udvlCAhLw5kdCtAQDAAoohpsMf6qourLBfyQgFGxzCR3eqJ6AVIx1Bvyre2TeW0KsH19z2kMBNRrw5geWYAs78LsOzcHBf8K/YAAAAAAAAAAAAAAAxPbeCY1Y5cmj1c5xA8JOaAFvfhA2IgKggFRUFZVi5T8SEOLDXctVOtkBCWiDAZ/9GhQJERJQosSH+UFDCUhFjdGnW0aMP1qXYqXIUhJQ9Yd2VStqpYC/HZn7+HnsuJbmJ9t/qsVXhj2WYA0GfL/S9687dI9n4+ao7BUTIqLmTuil3jU7NbNOrahVHvo6azzn4XyW/1SLrwx7ulYUx/m4vzvIlHHYpmLlP4V7wSgO9rCnfUWWYU+nYgAUWZY9OxWMPexhT5Y9mlEBhG54AGEjIqKltoe+DH73aN3bb5fT4WqXLyQgAW9+JERLMACggGK4yfCniqorG/xHAkLBNpfQ4Y3qCUjFWGfAv7pH5r0lxPrxNac9FFCjAW9+YAm2sAO/69AcHPwn/AsGAACQwn+GRMmyDynv0wAAAABJRU5ErkJggg==",
      ink: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAASAAAACACAYAAACr6LTaAAACEElEQVR42u3d0Q3DMAgFQNz9d3YX6E+JLPGcuwkimxhwpFAFAH/aloB0H0sQ+cJvhxC86/DZQw8hrAUvCGhBLjncFD9bC5bV3izv+khr2P78ip9pLbMWXnuDClqMWwzsJQjoa7K8apZ6cgfkc7ODuPssCfcxuI+RwZr74kAUPzIt9gXxI56BxAp6YkUPqIAAAAAAAAAAAAAAAAAAAAAAAAAAAACg/OMX6vxgQnIGAzqEwMBGFZC1gPNzz5EcbomfrQXLam+Wd32khHn001pmLbz2BhW0GLcY2EsQ0NdkedUs9eQOyOdmB3H3WRLuY3AfI4M198WBKH5kWuwL4kc8A4kV9MSKHlABAQAAAAAAAAAAAAAAAAAAAAAAAAAAQPnHL9T5wYTkDAZ0CIGBjSogawHn554jOdwSP1sLltXeLO/6SAnz6Ke1zFp47Q0qaDFuMbCXIKCvyfKqWerJHZDPzQ7i7rMk3MfgPkYGa+6LA1H8yLTYF8SPeAYSK+iJFT2gAgIAAAAAAAAAAAAAAAAAAAAAAAAAAIDyj1+o84MJyRkM6BACAxtVQNYCzs89R3K4JX62FiyrvVne9ZES5tFPa5m18NobVNBi3GJgL0FAX5PlVbPUkzsgn5sdxN1nSbiPwX2MDNbcFwei+JFpsS+IH/EMJFbQEyt6QAUEAAAAAAAAAAAAAAAAAAAAAAAAAHDaF8AWBzQPmH7TAAAAAElFTkSuQmCC"
    },
    "notification": {
      body: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAANAAAAA8CAYAAAAXIjSNAAABLUlEQVR42u3dzQ0BQQAF4EemF0W46kEBilCDIhSgB1dFqIarbDLsL7vxfTeCl4iZnR2bfQkAAAAAAAAAADADqyk+9H7cP14fb04XOTPKYTxrXwH0V9rMhFOR85uctkc2OZ9zyrs3bM/XJMntsMsYr5Mzj5yuS0U59Zwy5Uz5rTW8HJwDQRa6Czf22r02g8qZR04tV073nGIO+V+WvsNzDCADR86AHOdAMPaVCPb/5chxBILYxgYDCPI/18LV9tOba8Dm833XmHLkLDXHEQgs4cAAAgAAAAAAAAAAACDaGeS4Q2lcjQ3RzhBtBtHOIEc7gxztDNoZ5OAcCKKdQWuCdgY52hniJvNytDPgBx3tDKCdwf8McqKdAYhtbDCAINoZ5MiJdgbAAAIDCIAlewIHczYZMUzbTQAAAABJRU5ErkJggg==",
      ink: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAANAAAAA8CAYAAAAXIjSNAAAAj0lEQVR42u3dQQrAIAwEwG3o/7+sF/EBXirpDPQcbBbMySQAbGN9XepcreRN4PTnvE4JHLiB4BOvX9DO06yOmdQIpz8InMDpjwMBAAAAAAAAAAAAAAAAAAAAAAAA8exYvI0tcNjOIHDgBoLYzkBsZzCTGuH0B4ETOP0ROAAAAAAAAAAAAAAAAAAAAAAAfmgCaYRH0VdwkIUAAAAASUVORK5CYII="
    },
    "compacting": {
      body: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAQAAAAA2CAYAAAAoJkdiAAACFUlEQVR42u3cy03DQBAA0AlKLymCKz1QAEVQQ4qggPTAlSJSDZwiISt2/FvvOvPeDcnKJOvdYfzZiQDSOjw64Pr5/rskwOl8ORhmmKf0+js+84+XhDD/ho1OAK9f3xER8fPxtspxWU6+JGT811Bq/R2zD0CGyT91EdSOb/5VrAD6Tv7YH9Q9rvt5Q5Og1MSb8h1QddScf1uvv91UAHMHYK2Tv/Q/wNCJKDXxxk7E2vFrj38L86/5ewDZ1Z4AtUvQ2vGfdQFKAOxiAViASRJAtzTa8j2AtWO75mfJPKkx/7ZefyqAwid/zIkoHfvRd6gdv/b4Z/ZiCEACAIi7j27+l2Pdv6ceJ7744rcTXwUALgEACQAAAAgdgap2BMoeH8JegLA9VRIic0eg7PF15JH8S4y/CiB0pNERKdJ2RGqqI1D2+Doi4R4AOiLpiLTZ+EsA6IgUeTsiSQBIQHoCttERKHt8HZFwD4DQEUlHpK3G32YgCLsBAZcAj0uIW2nSV7KUerSSMf7pfDn0fe7Y+HOv//s+Z4v49x6PZYq/5firAMAlACABAAAAkbwjUOx8a6iORN4CJOY9BvQqKoSbgNFIQ4zbTqs1jhMfJiQAExCe/B7AUMm/5n7oGl1xlnYEyhIf9wAi035ocAkASACA9wCaegzoPQDvAaACACQAQAIAovhjwJodaXQEais+KgBAAgAkAABgv/4AEMA55/cq3TkAAAAASUVORK5CYII=",
      ink: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAQAAAAA2CAYAAAAoJkdiAAAAZUlEQVR42u3bMQEAAAjDsPk3DToGiQGuHjtIAAAAAAAAAAAAqDTP74MwhQkAAOaGuQFiBAAAAAAAAAAAAAAAAIjnK89XIEwAAMDcADGKEQAAAAAAAAAAAAAAAAAAAAAAAAAAuGkBAUsP8TiWPCIAAAAASUVORK5CYII="
    },
    "sleeping": {
      body: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAQgAAACUCAYAAABvJbdzAAACvUlEQVR42u3dMY7aQBSA4UfEHaCk4xAu3CDlCGktcYicgUNYSssRLLlJwSHSpUxOsamwVkhW5PFjoPi+ikWj3b8aMR5WLwIAAAAAAAAAAAAAAAAAAAAAAAAAAAAA/mezZPGv798+Sv7I779/IiLi64+fm7XBGjRoqNfwxR4JzLFBAHkbRNOP0fRj2roSGjRoqNOwXRpxO59S15XQoEFDnQZHDMAGAUTuNWfp1UnMXKVERBx2++n18XLdPOv6RoMGDesbfIIAHDEAGwTgq9YaNGio0bAt+aX3Bxj3qMeHKo/vD12b8kBFgwYNdRscMQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAiAqDc9YOC80YEqJBg4a6DeZiAGFwDmCDAF64QTT9GE0/pq0roUGDhjoNi4f33s6n1HUlNGjQUKfBEQOwQQCR9z2ItXerMXPXGhFx2O2n18fLVYMGDW/a4BME4IgB2CAA/4uhQYOGd2qYQj7HPP489/7QtR9D16Y8WNGgQUO9BkcMAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA4pWTtSLKJ/ikTe7RoEFD1QaDc4AwWQt4/gbR9GM0/Zi2roQGDRrqNGyXRtzOp9R1JTRo0FCnwREDsEEAkXvNWXp1EjNXKRERh91+en28XDfPur7RoEHD+gafIABHDMAGAfiqtQYNGmo0bEt+6f0Bxj3q8aHK4/tD16Y8UNGgQUPdBkcMAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACiwuCctcNCM4aEaNCgoW6DuRhAGJwD2CCAF24QTT9G049p60po0KChTsPi4b238yl1XQkNGjTUaXDEAGwQQOR9D2Lt3WrM3LVGRBx2++n18XLVoEHDmzb4BAE4YgA2CMD/YmjQoOGdGqaQzzGPP8+9P3Ttx9C1KQ9WNGjQUK/BEQMAWO4fPnjJ7IrkykkAAAAASUVORK5CYII=",
      ink: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAQgAAACUCAYAAABvJbdzAAAC6ElEQVR42u3dQW4DIQwFUBPl/lemmy6qdtE0DeEzfk/KmoaMjaEjXAUAHGl+fra4mX/IDdDd7n5/fgmO70aj8ROMtoNzVHDM5uPDj7JyhpSYxieqglBaWjmNz0MT3/kBEZwWCpSWsd89aZuDCsLqaeUCZxAAAIAXpYA/bc3/Hd8SBIQGZ8IBvwTBVQJkerHu9eNLEAJTgFz3xTZbDAEa9Uqyd2cuFlvjRZOSkDU7B0dKcrDFKPdBkLly7U6UuwNSQjCpthgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAClLwZQS3uwLI9hCQKCA3R3NzcJgpOCo12AVm4vVkKD9OsnKVl0+hvajC0LndmHUyfxvnMfewahvbsHVHJotsiOAx+S2Tw57Ho4nUE0rHCH4Dy2isH2c3mc2GJwld/H+dCC8QWZwBQgKlwJwsolOahw358gZsh+q5yuR3x/W4yLuZuCy6xcuxPl7oCUEEyqLQYAAAAAAAAAAAAAAAAAAAAAAABQZ/Zj3eJm/iE3QMultRx032ZVv3Z/1fneWBesCk49L+DJsnKGlJjGJ6qCUFpaOY3PQxOv16Ju5haKptvOIUAEJyrbZxKERqyCM21ObD3fPLYzCG3+dBI3tn9zClDJQWW7NkFo7+4BlRyaLbLDyf7RD+hwBqEKXvl8DMF5bBWD7efyOLHF4Cq/j/OhBeMLMoEpQFS4EoSVS3JQ4b4/QcyQ/VY5XY/4/rYY5T4IMleu3Ylyd0BKCCbVFgMAAAAAAAAAAAAAAAAAAAAAAACo824sm7sGv5l/yA3QcmktB923WaXLe3W6N9YFq4JTzwt4sqycISWm8YmqIJSWVk7j89DE67Wom7mFoum2cwgQwYnK9pkEoRGr4EybE1vPN4/tDEKbP53Eje3fnAJUclDZrk0Q2rt7QCWHZovscLJ/9AM6nEGogtMPqrqNn/LyFERVELYYAAAAAAAAAAAAAAAAAAAAAAAAAAAAAF19AK9BOSskUZiUAAAAAElFTkSuQmCC"
    },
    "waking": {
      body: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAANAAAABECAYAAADwU7shAAAB7UlEQVR42u3dPU7DMBQA4BeUO8DIxiE6dEHiCF0rcYiegUNUYuUIlbowcIhujHCKMoGqQn8SYidxv28DhbjG7/U5ieVEAAAAAABpVf4FfNssZtvdn++eXqohnW+IamEjsHMHdkn9uRKeoAKpDPQyPhKIXwG2HyhdnVcF4qICu+v2SkxUCVTA1CS1yXIdERFvj/edHNd3fySQKU+WwM6t6/7kGB8JNOLKQP/jI4FGOOXJXVnP/Xz7xw315kGX4yOBRjxlHHtgl9CfWum+7NuwSKDep1alT3lU7sPjU3f5jf3++REREQ/Pr1XKytC0HQhr4cAUrtdrnral2xo1GlegyXL9cy1w6nrhnOP6bgeyVqC239ZN5WqHdlV8t9r+9btjx24Ws23p1dpzIIGtPxIojt5u9ByIpAnU9Rqh1Xy6vb2+Sb6o71A7Q3vucOqb1Bq68Y6PKRxJqu6lVG0JJLD//bcpzjmWRK2V7vFPrVIEtv5E+33hSlvKcygxzk0gNxFoVYGaBtxqPt3mqAxt24GwFg4AAAAAAAAAAAAAAAAAAGAsqj7f6KYdO6BGyXsilPaGBm+cwKYiIIGgoGug1Dtw5trps9R2UIFAAgESCDwHCs+BUIFAAoEEAqLf9wO1vQbQjpcMq0AggQAJBMDwfQHkMPjH+qKsNgAAAABJRU5ErkJggg==",
      ink: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAANAAAABECAYAAADwU7shAAAAl0lEQVR42u3dQQ6AIAwEwIX4/y/DhReAIQoziWdj6dLIQRMAtmvjulrVBxrb8wgQCJDJwN/W51E3JhUlECCNvbZj77hfEaDvj+6TdtTTGruZeN5NiEMEBNX6oHAAmEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAPExdogfbIEAgQABQBwiAAAAAAAAAAAAAAAAAAAAAADA2zp4XhwHHm+J7QAAAABJRU5ErkJggg=="
    },
    "poke-left": {
      body: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAOgAAAAkCAYAAACDg3a3AAABIElEQVR42u3cwRGCMBAF0ODYC0VYiKVYA0VQAD3QiNXoyYuj4ACyIXnvqOgfR5fdiCYlIFvNpxvvt+tjzZO23dAsfWxUdkRuDZny1uWdo88Qa1/gkXJryCw9b2+nqTsv/Zgu/Tj7JL8eR732/iyVknfyhsbn1pLJwjXov8eEqTk7Kjsit4ZMedvmhXfQthuaNV8qHSm3hszS87JagypUmfIUKJAmLrNsPWdHnsmisqO6f+mZueXtXSs6KBhxAQUKJa5B5+bj15z9bf5+P27LtcDe2RG5NWTKW5ang4IRF1CgAACQz44KR/71EliDggJN/kgMOiiQ9Y4Kkbs4gA4KKFBQoIDroNacoIOCAgUUKCQ7KhS+uwDooIACBQUKALV7AtfyUpeFD+oCAAAAAElFTkSuQmCC",
      ink: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAOgAAAAkCAYAAACDg3a3AAAAN0lEQVR42u3BMQEAAADCoPVPbQ0PoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAeDeCpAABsvktkAAAAABJRU5ErkJggg=="
    },
    "poke-right": {
      body: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAOgAAAAkCAYAAACDg3a3AAABF0lEQVR42u3c0Q2CMBQF0ELcxSEYxFGcwSEYwB1YxGn0ix+iES3Qpu+c7yY3AR/to9iUgGp13wY8rpdnTsD5du/Wjj0yq0RepEy52+SeWnraLC/Qvxe61rxImRFz3+nXDhzGKQ3jtNk44ij122kht3dDy9zIKJls3IPmrqN/WWcfmVUiL1Km3H1ym+pBS/UMJXqUKJkRc1OrL4kUpgJppTCr7kEB+6D2Qe1HVp9rBoWKKVBQoEDa8y3uvD6e19mf9hiX43LW4kdklciLlCk3L9cMCpa4gAIFAIC6viRKhb8EAT0o0MaJCv5gjAIFnKhQ4wkAYAYFFCgoUMA+qH1QMIOCAgUUKCQnKgQ5AQDMoIACBQUKANG8APesV6xGD458AAAAAElFTkSuQmCC",
      ink: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAOgAAAAkCAYAAACDg3a3AAAAN0lEQVR42u3BMQEAAADCoPVPbQ0PoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAeDeCpAABsvktkAAAAABJRU5ErkJggg=="
    },
    "tickle": {
      body: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAOAAAAAoCAYAAADnlvY4AAAB5ElEQVR42u3cMU7DMBTG8QfKHWBkY+EGDF2QWNhZK3EIzsAhkFgYOEIlFgYOwdaxPUWZUkVVG1Incevy+09t6uTV/mr7xY2/CAAH42ysC8+mk9XVxeX6/fXLxzrWz/Pjqlm2+VkpdKlDs8x8uYj7t69i6km/PPqdG4OAw1F1HSG6Ml8ueo9G+8ZKGZlm08kqIqI5yueYVfrE3GemoV8Z+lV9G/HY06Vd6USJtKVN9CtTv6rthNvXz4iI+H66i9Ry2xqzPtb8QkPESqVP7LZZaVs9c9aXfsevX9V2Yn1S8/Vf5d4fbpIaMFesoWL3+QHliEm/MvQbPIVJyeuHuF9JTWFy3I+Ndd8yRgpKv7z6VV2m21JITSdOoZ70K7Oe1SlUdJ/Ruq5fPZqdyg+UfmXq539A4IDogIAOCOiAAHRAIDwLGjtW1TZXcjaP91mdyhkrNeYQq4s5Y9LvuPUzAwJSUEAKmvSozhibMbtes88Gya7njrnZdMw2pl/Z+gEAEDxhgqdI8IShH08YIHjCBE8RnjD04wnDU4QnDE8YniI8YejHE4YnDP14wvAU4QlDP54wPGHoxxMmeIrwhKEfTxgg7IYAoAMCOiAAHRAInjDBU4QnDE8YAFJQQArKU4QnDP14wgD/gV/E9MWypONENQAAAABJRU5ErkJggg==",
      ink: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAOAAAAAoCAYAAADnlvY4AAAAOUlEQVR42u3BMQEAAADCoPVP7W8GoAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAACAN4woAAH5TerlAAAAAElFTkSuQmCC"
    },
    "drag": {
      body: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAOAAAAAYCAYAAADj7PGVAAAA5klEQVR42u3cwQ2CQBAF0MHQi0VQiKVYg0VQgD3QiNXoycQQDRJwYcf3TkaRyU8YGVw0AthM83xwO5/ury8cL9dmyY6n9le6XvaMstWZ7eAzCLajAUEDwn9qx3PpeF5d6tP8XLpe9oyy1Zmt/fbC8ddK18ueUbY66k2OoF0/RNcPsdZ2e6uXPaNs+87mGhDClzAQf70Qv/bcO3fxsnS97BllqyObMyAYQUEDAhoQNCCgAUEDAlH43rfx2se75+Zuu5d62TPKVk82Z0AwgoIGBGKjH+TGin9CM/f9petlzyhb3ccmUMgDzZOR3gTiXTEAAAAASUVORK5CYII=",
      ink: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAOAAAAAYCAYAAADj7PGVAAAALElEQVR42u3BMQEAAADCoPVPbQsvoAAAAAAAAAAAAAAAAAAAAAAAAAAAgLcBVBgAAQs6ASwAAAAASUVORK5CYII="
    }
  };

  // ── mascot-core.js ───────────────────────────────────────────────────────
  const MIN_SHOW_MS = 1000;
  const SLEEP_AFTER_MS = 60000;
  const EXTRA_MIN_MS = 20000;
  const EXTRA_SPAN_MS = 20000;
  const REACTION_PRIORITY = 10;
  const CRAB_EXTRAS = ['idle-look', 'idle-wave', 'idle-laptop'];
  const CRAB_EXTRAS_PLAYGROUND = ['idle-look', 'idle-wave', 'idle-laptop', 'music'];
  const MOMENTS = {
    error: { state: 'error', animation: 'error', priority: 8, holdMs: 4800 },
    notification: { state: 'notification', animation: 'notification', priority: 7.5, holdMs: 5400 },
    compacting: { state: 'compacting', animation: 'compacting', priority: 7, holdMs: 4200 },
    celebrate: { state: 'celebrate', animation: 'happy', priority: 6.5, holdMs: 5600 },
    attention: { state: 'attention', animation: 'happy', priority: 5, holdMs: 5200 },
    music: { state: 'music', animation: 'music', priority: 2, holdMs: 12000 }
  };

  function freshStage(now) {
    return {
      level: { state: 'idle', animation: 'idle', priority: 1 },
      moment: null, queued: null, reaction: null, extra: null,
      waking: false, asleep: false, quietSince: now, nextExtraAt: 0, boostUntil: 0,
      current: null, clicks: []
    };
  }

  function wakeFromSleep(stage, now) {
    stage.quietSince = now;
    if (!stage.asleep) return false;
    stage.asleep = false;
    stage.waking = true;
    stage.extra = null;
    stage.nextExtraAt = 0;
    return true;
  }

  function playbackRateForStage(stage, now) {
    return Number(stage.boostUntil || 0) > now ? 1.25 : 1;
  }

  function startMoment(stage, name, now) {
    const next = MOMENTS[name];
    stage.moment = { state: next.state, animation: next.animation, priority: next.priority, until: now + next.holdMs };
  }

  function takeMoment(stage, name, now) {
    if (!MOMENTS[name]) return false;
    if (stage.moment !== null && now < stage.moment.until && stage.moment.priority > MOMENTS[name].priority) {
      stage.queued = name;
      return false;
    }
    startMoment(stage, name, now);
    return true;
  }

  function levelFromActiveInfo(info) {
    if (!info) return { state: 'idle', animation: 'idle', priority: 1 };
    if (info.hasError) return { state: 'error', animation: 'error', priority: 8 };
    if (info.needsApproval) return { state: 'notification', animation: 'notification', priority: 7.5 };
    if (info.isThinking) return { state: 'thinking', animation: 'thinking', priority: 6 };
    if (info.isRunning) return { state: 'typing', animation: 'typing', priority: 5 };
    if (info.isMusicMode || info.isNightLofi) return { state: 'music', animation: 'music', priority: 2 };
    return { state: 'idle', animation: 'idle', priority: 1 };
  }

  function decideStage(stage, now, level, around) {
    if (stage.moment !== null && now >= stage.moment.until) {
      stage.moment = null;
      if (stage.queued !== null) startMoment(stage, stage.queued, now);
      stage.queued = null;
    }
    if (stage.reaction !== null) return { key: stage.reaction.key, mode: stage.reaction.mode, priority: REACTION_PRIORITY };
    const held = stage.moment;
    const pick = held !== null && held.priority >= level.priority ? held : level;
    if (pick.state !== 'idle') {
      stage.asleep = false;
      stage.waking = false;
      stage.extra = null;
      stage.nextExtraAt = 0;
      stage.quietSince = now;
      return { key: pick.animation, mode: 'loop', priority: pick.priority };
    }
    if (!stage.asleep && !stage.waking && now - stage.quietSince >= SLEEP_AFTER_MS) {
      stage.asleep = true;
      stage.extra = null;
    }
    if (stage.asleep) return { key: 'sleeping', mode: 'loop', priority: 1 };
    if (stage.waking) return { key: 'waking', mode: 'once', priority: 1 };
    if (stage.extra === null && around.extrasAllowed && around.extras.length > 0) {
      if (stage.nextExtraAt === 0) stage.nextExtraAt = now + EXTRA_MIN_MS + around.random() * EXTRA_SPAN_MS;
      else if (now >= stage.nextExtraAt) stage.extra = around.extras[Math.floor(around.random() * around.extras.length)];
    }
    if (stage.extra !== null) return { key: stage.extra, mode: 'once', priority: 1 };
    return { key: 'idle', mode: 'loop', priority: 1 };
  }

  function finishStage(stage, key, now, random) {
    if (stage.reaction !== null && stage.reaction.key === key && !stage.reaction.fresh) stage.reaction = null;
    if (stage.extra === key) {
      stage.extra = null;
      stage.nextExtraAt = now + EXTRA_MIN_MS + random() * EXTRA_SPAN_MS;
    }
    if (key === 'waking') {
      stage.waking = false;
      stage.quietSince = now;
    }
  }

  function switchSettles(stage, next, now) {
    const current = stage.current;
    return current === null || current.mode !== 'loop' || current.priority === REACTION_PRIORITY ||
      next.priority > current.priority || now - current.start >= MIN_SHOW_MS;
  }

  function nextDecisionAt(stage, now, waitSettle, playMs) {
    let at = Infinity;
    if (stage.moment !== null) at = Math.min(at, stage.moment.until);
    if (waitSettle && stage.current !== null) at = Math.min(at, stage.current.start + MIN_SHOW_MS);
    if (stage.current !== null && stage.current.mode === 'once' && stage.current.done !== true) {
      at = Math.min(at, stage.current.start + playMs(stage.current.key));
    }
    if (!stage.asleep && !stage.waking && stage.level !== null && stage.level.state === 'idle') {
      at = Math.min(at, stage.quietSince + SLEEP_AFTER_MS);
    }
    if (stage.extra === null && stage.nextExtraAt > now) at = Math.min(at, stage.nextExtraAt);
    return at;
  }

  function cellSize(sheet, gutter) {
    return [sheet.box[2] + gutter * 2, sheet.box[3] + gutter * 2];
  }

  function frameOffset(sheet, frame, gutter) {
    const [cw, ch] = cellSize(sheet, gutter);
    const cols = sheet.columns || 8;
    return `translate(${-((frame % cols) * cw + gutter) * 2}px, ${-(Math.floor(frame / cols) * ch + gutter) * 2}px)`;
  }

  // ── pet-eggs.js (trimmed to local signals; zh-CN / zh-TW / en) ──────────
  const ESPRESSO_BOOST_MS = 10 * 60_000;
  const DEFAULT_COOLDOWN_MS = 30 * 60_000;
  const GRUMPY_WINDOW_MS = 5000;
  const GRUMPY_POKE_THRESHOLD = 10;
  const GRUMPY_DURATION_MS = 15_000;
  const STRETCH_INTERVAL_MS = 90 * 60_000;
  const KONAMI_SEQUENCE = ['arrowup', 'arrowup', 'arrowdown', 'arrowdown', 'arrowleft', 'arrowright', 'arrowleft', 'arrowright', 'b', 'a'];

  const ACCESSORIES = {
    'scholar-hat': { emoji: '🎓', label: { 'zh-CN': '书海学者帽', 'zh-TW': '書海學者帽', en: 'Scholar Cap' },
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 14"><polygon points="12,1 23,6 12,11 1,6" fill="#2b2d42"/><rect x="6" y="8" width="12" height="4" rx="1" fill="#1b1d2e"/><line x1="21" y1="6" x2="21" y2="13" stroke="#f5b841" stroke-width="1.6"/><circle cx="21" cy="13" r="1.4" fill="#f5b841"/></svg>' },
    'conductor-bowtie': { emoji: '🎻', label: { 'zh-CN': '蜂群指挥结', 'zh-TW': '蜂群指揮結', en: 'Conductor Bow' },
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 14"><polygon points="3,3 11,7 3,11" fill="#e63946"/><polygon points="21,3 13,7 21,11" fill="#e63946"/><rect x="10" y="5" width="4" height="4" rx="1" fill="#ffb703"/></svg>' },
    'breaker-shield': { emoji: '🛡️', label: { 'zh-CN': '熔断守护徽', 'zh-TW': '熔斷守護徽', en: 'Breaker Shield' },
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 18"><path d="M10 1 L18 4 V9 C18 13.5 14 16 10 17 C6 16 2 13.5 2 9 V4 Z" fill="#2563eb" stroke="#93c5fd" stroke-width="1.4"/><path d="M7 9 L9.3 11.4 L13.5 6.8" fill="none" stroke="#ffffff" stroke-width="1.8" stroke-linecap="round"/></svg>' },
    'tidy-headband': { emoji: '🧹', label: { 'zh-CN': '整理达人带', 'zh-TW': '整理達人帶', en: 'Tidy Headband' },
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 12"><rect x="2" y="4" width="20" height="4" rx="2" fill="#f8fafc" stroke="#64748b" stroke-width="1"/><circle cx="12" cy="6" r="2.2" fill="#ef4444"/><path d="M21 5 L24 3 M21 7 L24 9" stroke="#f8fafc" stroke-width="1.5"/></svg>' },
    'night-moon': { emoji: '🌙', label: { 'zh-CN': '守夜星月帽', 'zh-TW': '守夜星月帽', en: 'Night Owl Moon' },
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 14"><path d="M14 2 A6 6 0 1 0 14 12 A4.5 4.5 0 1 1 14 2 Z" fill="#fde047"/><circle cx="19" cy="4" r="1.2" fill="#fef08a"/><circle cx="5" cy="4" r="0.9" fill="#fef08a"/></svg>' },
    'green-crown': { emoji: '👑', label: { 'zh-CN': '连绿测试冠', 'zh-TW': '連綠測試冠', en: 'Green Streak Crown' },
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 14"><polygon points="2,12 4,4 9,8 12,2 15,8 20,4 22,12" fill="#fbbf24" stroke="#b45309" stroke-width="1"/><circle cx="12" cy="8" r="1.4" fill="#22c55e"/></svg>' },
    'contra-visor': { emoji: '🕶️', label: { 'zh-CN': '秘籍霓虹镜', 'zh-TW': '秘籍霓虹鏡', en: 'Contra Visor' },
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 12"><rect x="2" y="3" width="20" height="6" rx="2" fill="#0f172a" stroke="#38bdf8" stroke-width="1.4"/><line x1="4" y1="6" x2="20" y2="6" stroke="#f43f5e" stroke-width="2"/></svg>' },
    'duck-buddy': { emoji: '🦆', label: { 'zh-CN': '小黄鸭搭档', 'zh-TW': '小黃鴨搭檔', en: 'Rubber Duck' },
      svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 22 16"><circle cx="11" cy="7" r="4.5" fill="#facc15"/><ellipse cx="10" cy="12" rx="6" ry="3.2" fill="#facc15"/><polygon points="15,6 20,7.5 15,9" fill="#f97316"/><circle cx="12.5" cy="6" r="0.9" fill="#111827"/></svg>' }
  };

  const SEASONAL_SVGS = {
    '1024-flag': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 26 14"><line x1="4" y1="1" x2="4" y2="14" stroke="#94a3b8" stroke-width="1.6"/><rect x="5" y="1" width="19" height="9" rx="1.5" fill="#4d6bfe"/><text x="14.5" y="8" text-anchor="middle" font-size="6.5" font-family="monospace" font-weight="bold" fill="#fff">1024</text></svg>',
    lantern: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 16"><line x1="10" y1="0" x2="10" y2="3" stroke="#f59e0b" stroke-width="1.4"/><ellipse cx="10" cy="8" rx="6" ry="5" fill="#dc2626" stroke="#fbbf24" stroke-width="1"/><line x1="10" y1="13" x2="10" y2="16" stroke="#fbbf24" stroke-width="1.6"/></svg>',
    pumpkin: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 22 15"><rect x="10" y="1" width="2.2" height="3.2" fill="#16a34a"/><ellipse cx="11" cy="9" rx="7.5" ry="5" fill="#ea580c"/><polygon points="8,8 9.5,6.5 10.5,8" fill="#fef08a"/><polygon points="12.5,8 13.8,6.5 15,8" fill="#fef08a"/></svg>',
    santa: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 15"><path d="M4 11 C7 3 15 2 20 8 L17 11 Z" fill="#dc2626"/><rect x="3" y="10" width="16" height="3.5" rx="1.7" fill="#ffffff"/><circle cx="20.5" cy="8.5" r="2.1" fill="#ffffff"/></svg>'
  };

  const same = s => ({ 'zh-CN': s, 'zh-TW': s, en: s });
  const QUOTES = {
    petting: {
      cozy: { 'zh-CN': '呼噜呼噜~ 好舒服 ♥', 'zh-TW': '呼嚕呼嚕~ 好舒服 ♥', en: 'Purr~ feels nice ♥' },
      tsundere: { 'zh-CN': '哼，才不是喜欢被摸头呢 ♥', 'zh-TW': '哼，才不是喜歡被摸頭呢 ♥', en: 'Hmph, not like I enjoy headpats ♥' },
      zen: same('♥ +1')
    },
    espresso: {
      cozy: { 'zh-CN': '冰美式续命成功！1.25× 活力全开 ☕', 'zh-TW': '冰美式續命成功！1.25× 活力全開 ☕', en: 'Espresso boost! 1.25× energy ☕' },
      tsundere: { 'zh-CN': '勉为其难收下咖啡，帮你多盯一会儿 ☕', 'zh-TW': '勉為其難收下咖啡，幫你多盯一會兒 ☕', en: 'Fine, I will take the coffee ☕' },
      zen: same('☕ 1.25× · 10m')
    },
    cookie: {
      cozy: { 'zh-CN': '香脆小饼干，嚼嚼嚼~ 🍪', 'zh-TW': '香脆小餅乾，嚼嚼嚼~ 🍪', en: 'Crispy cookie, nom nom~ 🍪' },
      tsundere: { 'zh-CN': '嗯……饼干还算合格 🍪', 'zh-TW': '嗯……餅乾還算合格 🍪', en: 'Hmm... acceptable cookie 🍪' },
      zen: same('🍪')
    },
    fish: {
      cozy: { 'zh-CN': '最爱小鱼干！开跳庆祝舞 🐟✨', 'zh-TW': '最愛小魚乾！開跳慶祝舞 🐟✨', en: 'Dried fish! Happy crab dance 🐟✨' },
      tsundere: { 'zh-CN': '看在小鱼干的面子上原谅你啦 🐟', 'zh-TW': '看在小魚乾的面子上原諒你啦 🐟', en: 'Fine, dried fish wins me over 🐟' },
      zen: same('🐟 +2')
    },
    grumpy: {
      cozy: { 'zh-CN': '别戳啦钳子要夹人了! (╯°□°)╯', 'zh-TW': '別戳啦鉗子要夾人了! (╯°□°)╯', en: 'Hey! Watch the claws! (╯°□°)╯' },
      tsundere: { 'zh-CN': '再戳我就罢工给你看！摸摸头才行 💢', 'zh-TW': '再戳我就罷工給你看！摸摸頭才行 💢', en: 'Poke again and I strike! Headpat to apologize 💢' },
      zen: { 'zh-CN': '💢 钳子警告', 'zh-TW': '💢 鉗子警告', en: '💢 Claw warning' }
    },
    forgiven: {
      cozy: { 'zh-CN': '好吧好吧，原谅你啦~ ✨', 'zh-TW': '好吧好吧，原諒你啦~ ✨', en: 'Okay okay, all forgiven~ ✨' },
      tsundere: { 'zh-CN': '仅此一次，下不为例哼 ✨', 'zh-TW': '僅此一次，下不為例哼 ✨', en: 'Just this once, hmph ✨' },
      zen: { 'zh-CN': '✨ 和好', 'zh-TW': '✨ 和好', en: '✨ Peace' }
    },
    konami: {
      cozy: { 'zh-CN': '↑↑↓↓←→←→BA！8-bit 螃蟹迪斯科启动 🕹️🌈', 'zh-TW': '↑↑↓↓←→←→BA！8-bit 螃蟹迪斯可啟動 🕹️🌈', en: 'Konami Code! 8-bit Crab Disco engaged 🕹️🌈' },
      tsundere: { 'zh-CN': '居然记得科乐美秘籍…算你有点东西 🕶️', 'zh-TW': '居然記得科樂美秘籍…算你有點東西 🕶️', en: 'You remember the Konami Code? Not bad 🕶️' },
      zen: same('🕹️ Contra Crab')
    },
    dangerCmd: {
      cozy: { 'zh-CN': '检测到高危命令！大哥三思啊 🦀💦', 'zh-TW': '偵測到高危命令！大哥三思啊 🦀💦', en: 'Destructive command spotted — double check! 🦀💦' },
      tsundere: { 'zh-CN': '喂！你确定要这么干？删库我可救不了 🦀💦', 'zh-TW': '喂！你確定要這麼幹？刪庫我可救不了 🦀💦', en: 'Whoa! Sure about that command?! 🦀💦' },
      zen: { 'zh-CN': '⚠️ 高危指令', 'zh-TW': '⚠️ 高危指令', en: '⚠️ Destructive cmd' }
    },
    fridayDeploy: {
      cozy: { 'zh-CN': '周五傍晚不上生产！（真的要发吗？🦀）', 'zh-TW': '週五傍晚不上生產！（真的要發嗎？🦀）', en: 'No Friday evening deploys! (Sure about this? 🦀)' },
      tsundere: { 'zh-CN': '周五发生产？周末加班我可不陪你 🦀', 'zh-TW': '週五發生產？週末加班我可不陪你 🦀', en: 'Friday deploy? Don’t page me on Saturday 🦀' },
      zen: { 'zh-CN': '⚠️ 周五发布', 'zh-TW': '⚠️ 週五發布', en: '⚠️ Friday deploy' }
    },
    rubberDuck: {
      cozy: { 'zh-CN': '小黄鸭上线！讲讲哪一行卡住了？🦆', 'zh-TW': '小黃鴨上線！講講哪一行卡住了？🦆', en: 'Rubber duck ready! Walk me through it 🦆' },
      tsundere: { 'zh-CN': '好吧，借你一只小黄鸭，慢慢说给我听 🦆', 'zh-TW': '好吧，借你一隻小黃鴨，慢慢說給我聽 🦆', en: 'Fine, talk to the duck — I am listening 🦆' },
      zen: { 'zh-CN': '🦆 倾听中', 'zh-TW': '🦆 傾聽中', en: '🦆 Listening' }
    },
    shipIt: {
      cozy: { 'zh-CN': 'LGTM！火箭点火准备起飞 🚀✨', 'zh-TW': 'LGTM！火箭點火準備起飛 🚀✨', en: 'Ship it! Clearing launchpad 🚀✨' },
      tsundere: { 'zh-CN': '勉强给你个 LGTM 吧，记得跑单测 🚀', 'zh-TW': '勉強給你個 LGTM 吧，記得跑單測 🚀', en: 'Fine, LGTM — hope tests are green 🚀' },
      zen: { 'zh-CN': '🚀 LGTM', 'zh-TW': '🚀 LGTM', en: '🚀 Ship it' }
    },
    coffeeDraft: {
      cozy: { 'zh-CN': '干杯！来一口像素冰美式 ☕', 'zh-TW': '乾杯！來一口像素冰美式 ☕', en: 'Cheers! Virtual espresso break ☕' },
      tsundere: { 'zh-CN': '就知道靠咖啡续命，也给我倒一杯 ☕', 'zh-TW': '就知道靠咖啡續命，也給我倒一杯 ☕', en: 'Running on coffee again? Pour me one too ☕' },
      zen: { 'zh-CN': '☕ 续命', 'zh-TW': '☕ 續命', en: '☕ Coffee' }
    },
    nightOwl: {
      cozy: { 'zh-CN': '夜深啦，记得 commit 完早点睡 🌙', 'zh-TW': '夜深啦，記得 commit 完早點睡 🌙', en: 'Late night! Commit cleanly and get some rest 🌙' },
      tsundere: { 'zh-CN': '凌晨还在敲代码，不许熬坏了 🌙', 'zh-TW': '凌晨還在敲程式碼，不許熬壞了 🌙', en: 'Still coding past midnight? Don’t burn out 🌙' },
      zen: { 'zh-CN': '🌙 深夜守护', 'zh-TW': '🌙 深夜守護', en: '🌙 Night mode' }
    },
    stretch90m: {
      cozy: { 'zh-CN': '连续专注 90 分钟啦，伸个懒腰喝口水 💧', 'zh-TW': '連續專注 90 分鐘啦，伸個懶腰喝口水 💧', en: '90 min coding streak! Time to stretch & hydrate 💧' },
      tsundere: { 'zh-CN': '敲了 90 分钟了，快站起来活动肩膀 💧', 'zh-TW': '敲了 90 分鐘了，快站起來活動肩膀 💧', en: '90 minutes already — go stretch right now 💧' },
      zen: { 'zh-CN': '💧 90m 护眼', 'zh-TW': '💧 90m 護眼', en: '💧 90m break' }
    },
    waking: {
      cozy: { 'zh-CN': '哈欠~ 伸个懒腰继续干活 ☀️', 'zh-TW': '哈欠~ 伸個懶腰繼續幹活 ☀️', en: 'Yawn~ stretching and ready ☀️' },
      tsundere: { 'zh-CN': '我、我才没有打盹，只是在闭目思考！', 'zh-TW': '我、我才沒有打盹，只是在閉目思考！', en: 'I wasn’t sleeping, I was meditating!' },
      zen: { 'zh-CN': '☀️ 苏醒', 'zh-TW': '☀️ 甦醒', en: '☀️ Awake' }
    },
    taskDone: {
      cozy: { 'zh-CN': '任务完成啦！已暂停小游戏 🦀✨', 'zh-TW': '任務完成啦！已暫停小遊戲 🦀✨', en: 'Task finished! Mini game paused 🦀✨' },
      tsundere: { 'zh-CN': '活干完了，别玩啦，去看看结果 🦀', 'zh-TW': '活幹完了，別玩啦，去看看結果 🦀', en: 'Work’s done — go check the result 🦀' },
      zen: { 'zh-CN': '✅ 完成', 'zh-TW': '✅ 完成', en: '✅ Done' }
    }
  };

  const DANGER_CMD_RE = /(?:git\s+push\s+(?:--force|-f)\b|rm\s+-rf\b|drop\s+(?:table|database)\b|format\s+c:)/i;
  const DEPLOY_RE = /\b(?:deploy|release|prod|production)\b|发版|上线|生产环境|發版|上線|生產環境/i;
  const RUBBER_DUCK_RE = /\brubber\s*duck\b|小黄鸭|小黃鴨/i;
  const SHIP_IT_RE = /\b(?:ship\s+it|lgtm)\b/i;
  const COFFEE_RE = /\b(?:coffee|espresso|latte)\b|咖啡|冰美式|续命|續命/i;

  function createDefaultProfile() {
    return { version: 1, affinity: 0, snacksFed: 0, pokes: 0, pets: 0, unlocked: [], highScoreBugCatcher: 0, updatedAtMs: 0 };
  }

  function normalizeProfile(raw) {
    const base = createDefaultProfile();
    if (!raw || typeof raw !== 'object') return base;
    const n = k => Math.max(0, Math.floor(Number(raw[k]) || 0));
    return {
      version: 1,
      affinity: n('affinity'),
      snacksFed: n('snacksFed'),
      pokes: n('pokes'),
      pets: n('pets'),
      unlocked: Array.isArray(raw.unlocked) ? [...new Set(raw.unlocked.filter(k => typeof k === 'string' && Object.prototype.hasOwnProperty.call(ACCESSORIES, k)))] : [],
      highScoreBugCatcher: n('highScoreBugCatcher'),
      updatedAtMs: Number(raw.updatedAtMs) || 0
    };
  }

  function resolveSeasonalOverlay(d) {
    const m = d.getMonth() + 1;
    const day = d.getDate();
    if (m === 4 && day === 1) return { id: 'april-fools', upsideDown: true, svg: '' };
    if (m === 10 && day === 24) return { id: '1024-flag', svg: SEASONAL_SVGS['1024-flag'] };
    if ((m === 10 && day >= 29) || (m === 11 && day <= 1)) return { id: 'halloween', svg: SEASONAL_SVGS.pumpkin };
    if (m === 12 && day >= 23 && day <= 26) return { id: 'christmas', svg: SEASONAL_SVGS.santa };
    if ((m === 1 && day >= 25) || (m === 2 && day <= 12)) return { id: 'lunar-new-year', svg: SEASONAL_SVGS.lantern };
    if (d.getHours() < 5) return { id: 'night-owl', svg: ACCESSORIES['night-moon'].svg };
    return null;
  }

  function resolveActiveAccessory({ profile, pref = 'auto', date = new Date(), transientId = '' }) {
    if (transientId && ACCESSORIES[transientId]) return { id: transientId, svg: ACCESSORIES[transientId].svg };
    if (pref === 'none') return null;
    if (pref && pref !== 'auto' && ACCESSORIES[pref]) return { id: pref, svg: ACCESSORIES[pref].svg };
    const seasonal = resolveSeasonalOverlay(date);
    if (seasonal) return seasonal;
    const latest = profile.unlocked[profile.unlocked.length - 1];
    return latest && ACCESSORIES[latest] ? { id: latest, svg: ACCESSORIES[latest].svg } : null;
  }

  function createPettingTracker() {
    let lastX = null;
    let lastDir = 0;
    let reversals = 0;
    let travel = 0;
    let startAt = 0;
    let cooldownUntil = 0;
    return {
      move(x, nowMs) {
        if (nowMs < cooldownUntil) {
          lastX = x;
          return false;
        }
        if (lastX === null || nowMs - startAt > 1400) {
          lastX = x;
          lastDir = 0;
          reversals = 0;
          travel = 0;
          startAt = nowMs;
          return false;
        }
        const dx = x - lastX;
        if (Math.abs(dx) < 3) return false;
        const dir = dx > 0 ? 1 : -1;
        travel += Math.abs(dx);
        if (lastDir !== 0 && dir !== lastDir) reversals += 1;
        lastDir = dir;
        lastX = x;
        if (reversals >= 3 && travel >= 24) {
          reversals = 0;
          travel = 0;
          lastDir = 0;
          cooldownUntil = nowMs + 3500;
          return true;
        }
        return false;
      }
    };
  }

  function createKonamiTracker() {
    const buf = [];
    return {
      push(key) {
        const k = String(key || '').toLowerCase();
        if (!k) return false;
        buf.push(k);
        if (buf.length > KONAMI_SEQUENCE.length) buf.shift();
        if (buf.length !== KONAMI_SEQUENCE.length) return false;
        for (let i = 0; i < KONAMI_SEQUENCE.length; i++) if (buf[i] !== KONAMI_SEQUENCE[i]) return false;
        buf.length = 0;
        return true;
      }
    };
  }

  function createGrumpyTracker() {
    let pokes = [];
    let grumpyUntil = 0;
    return {
      poke(nowMs) {
        pokes = pokes.filter(t => nowMs - t <= GRUMPY_WINDOW_MS);
        pokes.push(nowMs);
        if (pokes.length >= GRUMPY_POKE_THRESHOLD) {
          pokes = [];
          grumpyUntil = nowMs + GRUMPY_DURATION_MS;
          return true;
        }
        return false;
      },
      forgive(nowMs) {
        const was = grumpyUntil > nowMs;
        grumpyUntil = 0;
        pokes = [];
        return was;
      }
    };
  }

  function computeDragTilt(vx) {
    const n = Number(vx) || 0;
    return Math.max(-18, Math.min(18, Math.round(n * 0.6 * 10) / 10));
  }

  // ── Stage (ui-runtime.js crab player + pet-stage.js) ────────────────────
  const mq = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
  const reduced = () => Boolean(mq && mq.matches);
  const DEFAULTS = { mode: 'companion', personality: 'cozy', accessory: 'auto', scale: 1, minWindowWidth: 960, reactToAgent: true, draftEggs: true };
  const opt = key => {
    const o = ctx.options || {};
    return o[key] === undefined ? DEFAULTS[key] : o[key];
  };
  const scale = () => Math.max(0.75, Math.min(2, Number(opt('scale')) || 1));
  const quiet = () => opt('mode') === 'focus';
  const quote = key => {
    const table = QUOTES[key];
    if (!table) return '';
    return ctx.t(table[opt('personality')] || table.cozy);
  };
  const L = {
    clawd: { 'zh-CN': 'Clawd 像素螃蟹：点戳、顺毛、拖动，右键打开菜单', 'zh-TW': 'Clawd 像素螃蟹：點戳、順毛、拖動，右鍵開啟選單', en: 'Clawd the pixel crab: poke, pet or drag; right-click for the menu' },
    espresso: { 'zh-CN': '投喂冰美式（1.25× 活力）', 'zh-TW': '餵冰美式（1.25× 活力）', en: 'Feed espresso (1.25× energy)' },
    cookie: { 'zh-CN': '投喂小饼干', 'zh-TW': '餵小餅乾', en: 'Feed a cookie' },
    fish: { 'zh-CN': '投喂小鱼干', 'zh-TW': '餵小魚乾', en: 'Feed dried fish' },
    duck: { 'zh-CN': '小黄鸭调试模式', 'zh-TW': '小黃鴨除錯模式', en: 'Rubber-duck mode' },
    music: { 'zh-CN': 'Lo-Fi 听歌', 'zh-TW': 'Lo-Fi 聽歌', en: 'Lo-fi music' },
    game: { 'zh-CN': '抓 Bug 小游戏', 'zh-TW': '抓 Bug 小遊戲', en: 'Bug-catcher mini game' },
    reset: { 'zh-CN': '回到右下角', 'zh-TW': '回到右下角', en: 'Back to the corner' },
    close: { 'zh-CN': '关闭小游戏', 'zh-TW': '關閉小遊戲', en: 'Close mini game' },
    hint: { 'zh-CN': '← / → 移动 · 接🪲躲🔥', 'zh-TW': '← / → 移動 · 接🪲躲🔥', en: '← / → move · catch 🪲 dodge 🔥' },
    best: { 'zh-CN': '最高', 'zh-TW': '最高', en: 'best' },
    unlocked: { 'zh-CN': '解锁配饰', 'zh-TW': '解鎖配飾', en: 'Unlocked' }
  };

  const timers = new Set();
  const setT = (fn, ms) => {
    const h = setTimeout(() => { timers.delete(h); fn(); }, Math.max(0, ms));
    timers.add(h);
    return h;
  };
  const clearT = h => {
    if (!h) return;
    clearTimeout(h);
    timers.delete(h);
  };

  let disposed = false;
  let stage = freshStage(Date.now());
  let stageTimer = 0;
  let currentAnim = null;
  let profile = createDefaultProfile();
  const DEFAULT_POS = { right: 28, bottom: 132 };
  let pos = { ...DEFAULT_POS };
  let musicMode = false;
  let duckMode = false;
  let discoUntil = 0;
  let wasRunning = false;
  let bubbleTimer = 0;
  let discoTimer = 0;
  let saveTimer = 0;
  let draftTimer = 0;
  let lastDraft = '';
  let press = null;
  const petting = createPettingTracker();
  const grumpy = createGrumpyTracker();
  const konami = createKonamiTracker();
  const cooldowns = new Map();
  const sessionStartMs = Date.now();

  ctx.style(`
.${P}{position:fixed;z-index:45;pointer-events:none;user-select:none;-webkit-user-select:none}
.${P}[hidden]{display:none!important}
.${P}-box{position:absolute;right:0;bottom:0;width:${BOX_W}px;height:${BOX_H}px;transform-origin:100% 100%}
.${P}-crab{position:absolute;inset:0;transform:rotate(var(--${P}-tilt,0deg));transition:transform 140ms cubic-bezier(.22,1,.36,1)}
.${P}-crab:not([data-ready]){visibility:hidden}
.${P}-crab.${P}-upside .${P}-sprite{transform:scaleY(-1)}
.${P}-crab.${P}-disco .${P}-sprite{animation:${P}-disco 1.2s linear infinite}
@keyframes ${P}-disco{from{filter:hue-rotate(0deg) saturate(1.45)}to{filter:hue-rotate(360deg) saturate(1.45)}}
.${P}-acc{position:absolute;left:72px;bottom:34px;width:24px;height:15px;transform:translateX(-50%);background:no-repeat center/contain;pointer-events:none;z-index:2}
.${P}-acc[hidden]{display:none}
.${P}-sprite{position:absolute;left:calc(var(--${P}-x,0) * 2px);top:calc(var(--${P}-y,0) * 2px);width:calc(var(--${P}-w,0) * 2px);height:calc(var(--${P}-h,0) * 2px);overflow:hidden}
.${P}-strip{position:relative;display:block;width:calc(var(--${P}-cell-w,0) * 16px);height:calc(var(--${P}-strip-h,0) * 2px);background-image:var(--${P}-sheet,none);background-repeat:no-repeat;background-size:calc(var(--${P}-cell-w,0) * 16px) auto;image-rendering:pixelated}
.${P}-strip::after{content:"";position:absolute;inset:0;background:var(--muted-foreground,#88929f);-webkit-mask:var(--${P}-ink,none) no-repeat 0 0/100% 100%;mask:var(--${P}-ink,none) no-repeat 0 0/100% 100%;image-rendering:pixelated}
.${P}-particles{position:absolute;inset:0;pointer-events:none;overflow:visible;z-index:3}
.${P}-particle{position:absolute;left:72px;bottom:30px;font-size:12px;line-height:1;animation:${P}-particle 940ms cubic-bezier(.2,.8,.2,1) forwards}
@keyframes ${P}-particle{0%{opacity:0;transform:translate(-50%,0) scale(.7)}20%{opacity:1;transform:translate(calc(-50% + var(--${P}-pdx,0px) * .4),-12px) scale(1.08)}100%{opacity:0;transform:translate(calc(-50% + var(--${P}-pdx,0px)),-38px) scale(.85)}}
.${P}-hit{position:absolute;left:48px;top:40px;width:48px;height:32px;padding:0;margin:0;border:0;background:transparent;pointer-events:auto;touch-action:none;cursor:grab;border-radius:8px}
.${P}-hit:active{cursor:grabbing}
.${P}-hit:focus-visible{outline:2px solid var(--ring,#7fa6ff);outline-offset:1px}
.${P}-float{position:absolute;right:0;bottom:calc(100% + 4px);pointer-events:auto;border-radius:10px;border:1px solid var(--border,rgba(255,255,255,.14));background:var(--popover,rgba(22,24,31,.96));color:var(--popover-foreground,#f4f9ff);box-shadow:0 8px 24px rgba(0,0,0,.28);font-size:11px;line-height:1.35}
.${P}-float[hidden]{display:none!important}
.${P}-left .${P}-float{right:auto;left:0}
.${P}-bubble{max-width:240px;padding:4px 9px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.${P}-menu{display:inline-flex;gap:3px;padding:4px 5px}
.${P}-menu button,.${P}-game button{width:26px;height:26px;border:0;border-radius:6px;background:transparent;color:inherit;font-size:13px;line-height:1;cursor:pointer;display:inline-flex;align-items:center;justify-content:center}
.${P}-menu button:hover,.${P}-game button:hover,.${P}-menu button[aria-pressed="true"]{background:rgba(127,127,127,.18)}
.${P}-game{padding:6px;width:292px}
.${P}-game canvas{display:block;width:280px;height:48px;border-radius:6px;background:rgba(127,127,127,.1)}
.${P}-hud{display:flex;align-items:center;gap:8px;margin-top:4px}
.${P}-hud span:nth-child(2){flex:1;opacity:.65}
@media (prefers-reduced-motion: reduce){.${P}-particles{display:none}.${P}-crab{transition:none}.${P}-crab.${P}-disco .${P}-sprite{animation:none}}
`);

  // ── DOM ──
  const el = ctx.el;
  const root = ctx.root('pet');
  const strip = el('span', { class: `${P}-strip` });
  const sprite = el('span', { class: `${P}-sprite` }, strip);
  const accEl = el('span', { class: `${P}-acc`, hidden: true });
  const particlesEl = el('span', { class: `${P}-particles` });
  const hit = el('button', { type: 'button', class: `${P}-hit`, 'aria-label': ctx.t(L.clawd), title: ctx.t(L.clawd), 'aria-haspopup': 'menu' });
  const crab = el('div', { class: `${P}-crab` }, [accEl, sprite, particlesEl, hit]);
  const box = el('div', { class: `${P}-box` }, crab);
  const bubbleEl = el('div', { class: [`${P}-float`, `${P}-bubble`], role: 'status', hidden: true });

  const menuBtn = (act, glyph, label) => el('button', { type: 'button', role: 'menuitem', 'data-act': act, title: ctx.t(label), 'aria-label': ctx.t(label), text: glyph });
  const duckBtn = menuBtn('duck', '🦆', L.duck);
  const musicBtn = menuBtn('music', '🎵', L.music);
  const gameBtn = menuBtn('game', '🕹️', L.game);
  const menuEl = el('div', { class: [`${P}-float`, `${P}-menu`], role: 'menu', hidden: true, on: { click: onMenuClick } }, [
    menuBtn('espresso', '☕', L.espresso), menuBtn('cookie', '🍪', L.cookie), menuBtn('fish', '🐟', L.fish),
    duckBtn, musicBtn, gameBtn, menuBtn('reset', '↺', L.reset)
  ]);
  const gameCanvas = el('canvas', { width: '280', height: '48', 'aria-label': ctx.t(L.game) });
  const scoreEl = el('span', { text: '🪲 0' });
  const gameEl = el('div', { class: [`${P}-float`, `${P}-game`], hidden: true }, [
    gameCanvas,
    el('div', { class: `${P}-hud` }, [
      scoreEl,
      el('span', { text: ctx.t(L.hint) }),
      el('button', { type: 'button', title: ctx.t(L.close), 'aria-label': ctx.t(L.close), text: '✕', on: { click: () => toggleGame(false) } })
    ])
  ]);
  root.append(box, bubbleEl, menuEl, gameEl);

  // ── Layout & persistence ──
  function applyPos() {
    const s = scale();
    const w = Math.round(BOX_W * s);
    const h = Math.round(BOX_H * s);
    pos.right = Math.max(0, Math.min(Math.max(0, window.innerWidth - w), pos.right));
    pos.bottom = Math.max(0, Math.min(Math.max(0, window.innerHeight - h), pos.bottom));
    const st = root.style;
    st.width = `${w}px`;
    st.height = `${h}px`;
    st.right = `${pos.right}px`;
    st.bottom = `${pos.bottom}px`;
    box.style.transform = s === 1 ? '' : `scale(${s})`;
    root.classList.toggle(`${P}-left`, pos.right > window.innerWidth / 2);
  }

  function applyVisibility() {
    root.hidden = window.innerWidth < (Number(opt('minWindowWidth')) || 0);
  }

  function persistNow() {
    clearT(saveTimer);
    saveTimer = 0;
    ctx.call('save', { pos, profile }).catch(() => {});
  }

  function scheduleSave() {
    clearT(saveTimer);
    saveTimer = setT(persistNow, 600);
  }

  // ── Rendering ──
  function bubble(text, holdMs = 4500) {
    if (!text || quiet()) return;
    bubbleEl.textContent = text;
    bubbleEl.hidden = false;
    clearT(bubbleTimer);
    bubbleTimer = setT(() => { bubbleEl.hidden = true; }, holdMs);
  }

  function particle(glyph, count = 1) {
    if (reduced() || !glyph) return;
    for (let i = 0; i < count; i++) {
      const sp = el('span', { class: `${P}-particle`, text: glyph, style: { [`--${P}-pdx`]: `${Math.round((Math.random() - 0.5) * 40)}px`, animationDelay: `${i * 70}ms` } });
      particlesEl.append(sp);
      setT(() => sp.remove(), 980 + i * 70);
    }
  }

  function renderAccessory() {
    const active = resolveActiveAccessory({
      profile,
      pref: opt('accessory'),
      date: new Date(),
      transientId: duckMode ? 'duck-buddy' : discoUntil > Date.now() ? 'contra-visor' : ''
    });
    crab.classList.toggle(`${P}-upside`, Boolean(active?.upsideDown));
    if (active && active.svg) {
      accEl.style.backgroundImage = `url("data:image/svg+xml,${encodeURIComponent(active.svg)}")`;
      accEl.hidden = false;
    } else {
      accEl.style.backgroundImage = '';
      accEl.hidden = true;
    }
  }

  function unlock(id) {
    if (!ACCESSORIES[id] || profile.unlocked.includes(id)) return;
    profile.unlocked.push(id);
    profile.affinity += 5;
    profile.updatedAtMs = Date.now();
    scheduleSave();
    renderAccessory();
    const acc = ACCESSORIES[id];
    bubble(`✨ ${ctx.t(L.unlocked)}: ${acc.emoji} ${ctx.t(acc.label)}`, 5200);
    particle('✨', 3);
  }

  function addAffinity(n) {
    profile.affinity += n;
    profile.updatedAtMs = Date.now();
    if (profile.affinity >= 30) unlock('scholar-hat');
    scheduleSave();
  }

  function playAnim(key, mode) {
    if (currentAnim) {
      try { currentAnim.cancel(); } catch {}
      currentAnim = null;
    }
    const sheet = CRAB_SHEETS[key];
    if (!sheet) return;
    if (reduced() || typeof strip.animate !== 'function') {
      strip.style.transform = frameOffset(sheet, sheet.still, CRAB_GUTTER);
      return;
    }
    strip.style.transform = '';
    const rate = playbackRateForStage(stage, Date.now());
    const duration = Math.max(120, Math.round((sheet.frames * CRAB_FRAME_MS) / rate));
    const keyframes = [];
    for (let f = 0; f < sheet.frames; f++) {
      keyframes.push({ offset: f / sheet.frames, transform: frameOffset(sheet, f, CRAB_GUTTER), easing: 'steps(1)' });
    }
    keyframes.push({ offset: 1, transform: frameOffset(sheet, mode === 'loop' ? 0 : sheet.frames - 1, CRAB_GUTTER) });
    let anim;
    try {
      anim = strip.animate(keyframes, { duration, iterations: mode === 'loop' ? Infinity : 1, fill: 'forwards' });
    } catch {
      strip.style.transform = frameOffset(sheet, sheet.still, CRAB_GUTTER);
      return;
    }
    currentAnim = anim;
    if (mode === 'once' && anim.finished && typeof anim.finished.then === 'function') {
      anim.finished.then(() => {
        if (disposed || currentAnim !== anim || !stage.current || stage.current.key !== key || stage.current.done) return;
        stage.current.done = true;
        finishStage(stage, key, Date.now(), Math.random);
        step();
      }, () => {});
    }
  }

  function showSheet(next, now) {
    const sheet = CRAB_SHEETS[next.key];
    const urls = CRAB_SHEET_URLS[next.key];
    if (!sheet || !urls) return;
    const [cw, ch] = cellSize(sheet, CRAB_GUTTER);
    stage.current = { key: next.key, mode: next.mode, priority: next.priority, start: now };
    if (stage.reaction && stage.reaction.key === next.key) stage.reaction.fresh = false;
    const st = crab.style;
    st.setProperty(`--${P}-sheet`, `url("${urls.body}")`);
    st.setProperty(`--${P}-ink`, `url("${urls.ink}")`);
    st.setProperty(`--${P}-x`, String(sheet.box[0]));
    st.setProperty(`--${P}-y`, String(sheet.box[1]));
    st.setProperty(`--${P}-w`, String(sheet.box[2]));
    st.setProperty(`--${P}-h`, String(sheet.box[3]));
    st.setProperty(`--${P}-cell-w`, String(cw));
    st.setProperty(`--${P}-strip-h`, String(ch * Math.ceil(sheet.frames / 8)));
    crab.setAttribute('data-animation', next.key);
    playAnim(next.key, next.mode);
    crab.setAttribute('data-ready', '');
  }

  function step() {
    if (disposed) return;
    const now = Date.now();
    const playMs = k => (CRAB_SHEETS[k]?.frames || 1) * CRAB_FRAME_MS;
    if (stage.current && stage.current.mode === 'once' && !stage.current.done && now - stage.current.start >= playMs(stage.current.key)) {
      stage.current.done = true;
      finishStage(stage, stage.current.key, now, Math.random);
    }
    const next = decideStage(stage, now, stage.level, {
      extras: opt('mode') === 'playground' ? CRAB_EXTRAS_PLAYGROUND : CRAB_EXTRAS,
      extrasAllowed: !reduced() && !document.hidden && !quiet(),
      random: Math.random
    });
    const switching = !stage.current || next.key !== stage.current.key || Boolean(stage.reaction && stage.reaction.fresh);
    const settled = switchSettles(stage, next, now);
    if (switching && settled) showSheet(next, now);
    clearT(stageTimer);
    stageTimer = 0;
    const at = nextDecisionAt(stage, now, switching && !settled, playMs);
    if (at !== Infinity) stageTimer = setT(() => { stageTimer = 0; step(); }, at - now);
  }

  function react(key, glyph, count) {
    stage.reaction = { key, mode: 'once', fresh: true };
    particle(glyph, count);
    step();
  }

  // ── Agent activity & ambient eggs ──
  function syncActivity() {
    if (disposed || document.hidden) return;
    const now = Date.now();
    const watch = opt('reactToAgent');
    const running = watch && Boolean(document.querySelector(RUN_SEL));
    const approval = watch && Boolean(document.querySelector(APPROVAL_SEL));
    if (wasRunning && !running) {
      takeMoment(stage, 'attention', now);
      if (new Date(now).getHours() < 5) unlock('night-moon');
      if (gameActive) {
        toggleGame(false);
        bubble(quote('taskDone'));
      }
    }
    wasRunning = running;
    const level = levelFromActiveInfo({
      isRunning: running,
      needsApproval: approval,
      isThinking: duckMode,
      isMusicMode: musicMode || discoUntil > now,
      isNightLofi: new Date(now).getHours() < 5 && !quiet()
    });
    const changed = !stage.level || stage.level.state !== level.state;
    stage.level = level;
    if (!quiet()) {
      const canFire = (k, cd) => {
        const last = Number(cooldowns.get(k) || 0);
        if (last > 0 && now - last < cd) return false;
        cooldowns.set(k, now);
        return true;
      };
      if (new Date(now).getHours() < 5 && canFire('nightOwl', 6 * 60 * 60_000)) {
        unlock('night-moon');
        bubble(quote('nightOwl'), 5500);
        particle('🌙', 2);
      } else if (now - sessionStartMs >= STRETCH_INTERVAL_MS && canFire('stretch90m', STRETCH_INTERVAL_MS)) {
        stage.reaction = { key: 'waking', mode: 'once', fresh: true };
        bubble(quote('stretch90m'), 5500);
        particle('💧', 2);
        step();
        return;
      }
    }
    if (changed) step();
  }

  function checkDraft(text) {
    if (!opt('draftEggs') || quiet()) return;
    const txt = String(text || '').trim().slice(0, 4000);
    if (!txt || txt === lastDraft) return;
    lastDraft = txt;
    const now = Date.now();
    const d = new Date(now);
    const canFire = k => {
      const last = Number(cooldowns.get(k) || 0);
      if (last > 0 && now - last < DEFAULT_COOLDOWN_MS) return false;
      cooldowns.set(k, now);
      return true;
    };
    let egg = null;
    if (DANGER_CMD_RE.test(txt) && canFire('dangerCmd')) egg = { key: 'dangerCmd', animation: 'error', particle: '💦' };
    else if (d.getDay() === 5 && d.getHours() >= 16 && DEPLOY_RE.test(txt) && canFire('fridayDeploy')) egg = { key: 'fridayDeploy', animation: 'notification', particle: '⚠️' };
    else if (RUBBER_DUCK_RE.test(txt) && canFire('rubberDuck')) egg = { key: 'rubberDuck', animation: 'thinking', particle: '🦆', accessoryId: 'duck-buddy' };
    else if (SHIP_IT_RE.test(txt) && canFire('shipIt')) egg = { key: 'shipIt', animation: 'happy', particle: '🚀', count: 4 };
    else if (opt('mode') === 'playground' && COFFEE_RE.test(txt) && canFire('coffeeDraft')) egg = { key: 'coffeeDraft', animation: 'happy', particle: '☕' };
    if (!egg) return;
    wakeFromSleep(stage, now);
    if (egg.accessoryId) unlock(egg.accessoryId);
    bubble(quote(egg.key), 5200);
    react(egg.animation, egg.particle, egg.count || 2);
  }

  // ── Interactions ──
  function closeMenu() {
    menuEl.hidden = true;
    hit.setAttribute('aria-expanded', 'false');
  }

  function toggleMenu() {
    menuEl.hidden = !menuEl.hidden;
    hit.setAttribute('aria-expanded', String(!menuEl.hidden));
    if (!menuEl.hidden) {
      bubbleEl.hidden = true;
      menuEl.querySelector('button')?.focus?.();
    }
  }

  function triggerDisco() {
    const now = Date.now();
    discoUntil = now + 8000;
    crab.classList.add(`${P}-disco`);
    wakeFromSleep(stage, now);
    takeMoment(stage, 'music', now);
    unlock('contra-visor');
    bubble(quote('konami'), 6000);
    particle('🌈', 3);
    renderAccessory();
    step();
    clearT(discoTimer);
    discoTimer = setT(() => {
      crab.classList.remove(`${P}-disco`);
      renderAccessory();
      step();
    }, 8100);
  }

  function onMenuClick(ev) {
    ev.stopPropagation();
    const btn = ev.target.closest('button');
    if (!btn) return;
    const act = btn.getAttribute('data-act');
    const now = Date.now();
    closeMenu();
    if (act === 'espresso' || act === 'cookie' || act === 'fish') {
      profile.snacksFed += 1;
      wakeFromSleep(stage, now);
      if (act === 'espresso') {
        stage.boostUntil = now + ESPRESSO_BOOST_MS;
        grumpy.forgive(now);
        addAffinity(2);
        bubble(quote('espresso'));
        react('happy', '☕', 2);
      } else if (act === 'cookie') {
        addAffinity(1);
        bubble(quote('cookie'));
        react('happy', '🍪', 2);
      } else {
        grumpy.forgive(now);
        addAffinity(3);
        bubble(quote('fish'));
        react('happy', '🐟', 4);
      }
    } else if (act === 'duck') {
      duckMode = !duckMode;
      duckBtn.setAttribute('aria-pressed', String(duckMode));
      if (duckMode) {
        unlock('duck-buddy');
        bubble(quote('rubberDuck'));
        particle('🦆', 1);
      }
      renderAccessory();
      syncActivity();
      step();
    } else if (act === 'music') {
      musicMode = !musicMode;
      musicBtn.setAttribute('aria-pressed', String(musicMode));
      if (musicMode) wakeFromSleep(stage, now);
      syncActivity();
      step();
    } else if (act === 'game') {
      toggleGame(!gameActive);
    } else if (act === 'reset') {
      pos = { ...DEFAULT_POS };
      applyPos();
      scheduleSave();
    }
  }

  ctx.on(hit, 'contextmenu', ev => {
    ev.preventDefault();
    ev.stopPropagation();
    toggleMenu();
  });

  ctx.on(hit, 'click', ev => {
    ev.stopPropagation();
    if (ev.detail === 0) toggleMenu();
  });

  ctx.on(hit, 'pointerdown', ev => {
    if (ev.button !== 0) return;
    closeMenu();
    const now = Date.now();
    if (wakeFromSleep(stage, now)) bubble(quote('waking'), 3200);
    press = { id: ev.pointerId, x: ev.clientX, y: ev.clientY, lastX: ev.clientX, right: pos.right, bottom: pos.bottom, lifted: false };
    try { hit.setPointerCapture(ev.pointerId); } catch {}
  });

  ctx.on(hit, 'pointermove', ev => {
    const now = Date.now();
    if (press && ev.pointerId === press.id) {
      const vx = ev.clientX - press.lastX;
      press.lastX = ev.clientX;
      if (!press.lifted) {
        if (Math.hypot(ev.clientX - press.x, ev.clientY - press.y) < 4) return;
        press.lifted = true;
        stage.clicks = [];
        stage.reaction = { key: 'drag', mode: 'loop', fresh: true };
        step();
      }
      crab.style.setProperty(`--${P}-tilt`, `${reduced() ? 0 : computeDragTilt(vx)}deg`);
      pos.right = press.right - (ev.clientX - press.x);
      pos.bottom = press.bottom - (ev.clientY - press.y);
      applyPos();
      return;
    }
    if (ev.buttons === 0 && petting.move(ev.clientX, now)) {
      const woke = wakeFromSleep(stage, now);
      const forgave = grumpy.forgive(now);
      profile.pets += 1;
      addAffinity(1);
      bubble(quote(forgave ? 'forgiven' : woke ? 'waking' : 'petting'));
      react('happy', '♥', 3);
    }
  });

  const endPress = (ev, allowPoke) => {
    if (!press || ev.pointerId !== press.id) return;
    const lifted = press.lifted;
    press = null;
    crab.style.setProperty(`--${P}-tilt`, '0deg');
    if (lifted) {
      stage.reaction = null;
      scheduleSave();
      step();
      return;
    }
    if (!allowPoke) return;
    const now = Date.now();
    profile.pokes += 1;
    if (grumpy.poke(now)) {
      bubble(quote('grumpy'));
      react('error', '💢', 2);
      return;
    }
    if (stage.clicks.length > 0 && now - stage.clicks[stage.clicks.length - 1] > 450) stage.clicks = [];
    stage.clicks.push(now);
    if (stage.clicks.length >= 4) {
      stage.clicks = [];
      addAffinity(1);
      react('tickle', '✨', 2);
      return;
    }
    const r = hit.getBoundingClientRect();
    react(ev.clientX - r.left < r.width / 2 ? 'poke-left' : 'poke-right');
  };
  ctx.on(hit, 'pointerup', ev => endPress(ev, true));
  ctx.on(hit, 'pointercancel', ev => endPress(ev, false));

  const editable = t => Boolean(t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(String(t.tagName || '').toUpperCase())));

  ctx.on(document, 'click', ev => {
    if (!menuEl.hidden && !root.contains(ev.target)) closeMenu();
  }, true);

  const gameKeys = { left: false, right: false };
  ctx.on(document, 'keydown', ev => {
    if (root.hidden) return;
    if (ev.key === 'Escape' && (!menuEl.hidden || gameActive) && (root.contains(ev.target) || !editable(ev.target))) {
      closeMenu();
      toggleGame(false);
      return;
    }
    if (editable(ev.target)) return;
    if (gameActive && (ev.key === 'ArrowLeft' || ev.key === 'ArrowRight')) {
      gameKeys[ev.key === 'ArrowLeft' ? 'left' : 'right'] = true;
      ev.preventDefault();
    }
    if (konami.push(ev.key)) triggerDisco();
  }, true);
  ctx.on(document, 'keyup', ev => {
    if (ev.key === 'ArrowLeft') gameKeys.left = false;
    if (ev.key === 'ArrowRight') gameKeys.right = false;
  }, true);

  ctx.on(document, 'input', ev => {
    const t = ev.target;
    if (!opt('draftEggs') || quiet() || !(t instanceof Element) || !t.closest('[data-testid="agent-input-box"]')) return;
    clearT(draftTimer);
    draftTimer = setT(() => checkDraft('value' in t ? t.value : t.textContent), 700);
  }, true);

  ctx.on(window, 'resize', () => {
    applyVisibility();
    applyPos();
  }, { passive: true });

  ctx.on(document, 'visibilitychange', () => {
    if (!document.hidden) syncActivity();
  });

  if (mq && typeof mq.addEventListener === 'function') {
    ctx.on(mq, 'change', () => {
      if (stage.current) playAnim(stage.current.key, stage.current.mode);
    });
  }

  // ── 48px bug-catcher mini game (pet-stage.js) ──
  let gameActive = false;
  let gameRaf = 0;
  let g = null;

  function renderScore() {
    scoreEl.textContent = `🪲 ${g ? g.score : 0} (${ctx.t(L.best)} ${profile.highScoreBugCatcher || 0})`;
  }

  function gameLoop(ts) {
    gameRaf = 0;
    if (!gameActive || disposed) return;
    const dt = Math.min(0.05, Math.max(0, (ts - g.last) / 1000));
    g.last = ts;
    if (gameKeys.left) g.x = Math.max(14, g.x - 150 * dt);
    if (gameKeys.right) g.x = Math.min(266, g.x + 150 * dt);
    if (ts - g.spawn > 750) {
      g.spawn = ts;
      g.items.push({ x: 14 + Math.random() * 252, y: 0, bad: Math.random() < 0.28, vy: 28 + Math.random() * 22 });
    }
    const c = g.ctx;
    if (c) {
      c.clearRect(0, 0, 280, 48);
      c.fillStyle = 'rgba(217,119,87,0.92)';
      c.fillRect(g.x - 10, 36, 20, 9);
      c.fillStyle = '#1b1918';
      c.fillRect(g.x - 5, 38, 3, 3);
      c.fillRect(g.x + 2, 38, 3, 3);
      c.font = '12px sans-serif';
      c.textAlign = 'center';
    }
    const kept = [];
    for (const it of g.items) {
      it.y += it.vy * dt;
      if (it.y >= 32 && it.y <= 46 && Math.abs(it.x - g.x) <= 14) {
        if (it.bad) {
          g.score = Math.max(0, g.score - 1);
          particle('🔥', 1);
        } else {
          g.score += 1;
          if (g.score > (profile.highScoreBugCatcher || 0)) {
            profile.highScoreBugCatcher = g.score;
            if (g.score >= 15) unlock('green-crown');
            scheduleSave();
          }
        }
        renderScore();
        continue;
      }
      if (it.y < 52) {
        if (c) c.fillText(it.bad ? '🔥' : '🪲', it.x, it.y + 8);
        kept.push(it);
      }
    }
    g.items = kept;
    gameRaf = requestAnimationFrame(gameLoop);
  }

  function toggleGame(open) {
    gameActive = Boolean(open);
    gameEl.hidden = !gameActive;
    gameBtn.setAttribute('aria-pressed', String(gameActive));
    gameKeys.left = false;
    gameKeys.right = false;
    if (gameRaf) cancelAnimationFrame(gameRaf);
    gameRaf = 0;
    if (!gameActive) return;
    let c2d = null;
    try { c2d = gameCanvas.getContext('2d'); } catch {}
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    g = { x: 140, score: 0, items: [], spawn: t0, last: t0, ctx: c2d };
    bubbleEl.hidden = true;
    renderScore();
    gameRaf = requestAnimationFrame(gameLoop);
  }

  ctx.onOptions(() => {
    hit.setAttribute('aria-label', ctx.t(L.clawd));
    applyVisibility();
    applyPos();
    renderAccessory();
    if (quiet()) bubbleEl.hidden = true;
    syncActivity();
    step();
  });

  // ── Boot ──
  applyVisibility();
  applyPos();
  renderAccessory();
  syncActivity();
  step();
  ctx.every(1200, syncActivity);
  ctx.call('load').then(data => {
    if (disposed || !data) return;
    profile = normalizeProfile(data.profile);
    if (data.pos && Number.isFinite(data.pos.right) && Number.isFinite(data.pos.bottom)) pos = { right: data.pos.right, bottom: data.pos.bottom };
    applyPos();
    renderAccessory();
  }, () => {});

  ctx.cleanup(() => {
    const pendingSave = Boolean(saveTimer);
    disposed = true;
    if (currentAnim) {
      try { currentAnim.cancel(); } catch {}
      currentAnim = null;
    }
    if (gameRaf) cancelAnimationFrame(gameRaf);
    gameRaf = 0;
    gameActive = false;
    for (const h of timers) clearTimeout(h);
    timers.clear();
    if (pendingSave) ctx.call('save', { pos, profile }).catch(() => {});
  });
});
