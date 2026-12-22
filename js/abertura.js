// Abertura animada da logo na primeira abertura de tela do dia (aprovada em 22/12/2026, rascunho 12).
// A seta se desenha, as letras surgem, silhuetas saem de trás e a própria logo abre o sistema.
// Um toque pula. ?abertura=1 força a abertura; ?abertura=lento toca em câmera lenta.
const CHAVE = 'ss_abertura_v2_dia';
const param = new URLSearchParams(location.search).get('abertura');
const K = param === 'lento' ? 4 : 1;   // escala de tempo (.8 rápida, 1 normal, 1.3 calma)

// Vetores oficiais (LOGO_SANDSTRIDE.ai)
const SETA = new Path2D("M 1759.164062 102.191406 C 1759.164062 103.128906 1759.144531 104.066406 1759.125 105.003906 C 1759.074219 106.714844 1758.980469 108.40625 1758.855469 110.121094 C 1758.855469 110.171875 1758.839844 110.246094 1758.839844 110.316406 C 1758.710938 111.976562 1758.53125 113.613281 1758.335938 115.273438 C 1758.296875 115.523438 1758.261719 115.777344 1758.226562 116.03125 C 1758.117188 116.804688 1758.007812 117.597656 1757.882812 118.390625 C 1757.738281 119.273438 1757.578125 120.171875 1757.414062 121.054688 C 1756.929688 123.722656 1756.316406 126.371094 1755.613281 128.984375 C 1755.378906 129.867188 1755.125 130.730469 1754.875 131.613281 C 1754.082031 134.210938 1753.199219 136.785156 1752.207031 139.34375 C 1750.964844 142.53125 1749.558594 145.683594 1747.976562 148.785156 C 1747.597656 149.523438 1747.21875 150.242188 1746.820312 150.964844 C 1746.425781 151.703125 1746.027344 152.421875 1745.613281 153.125 C 1745.234375 153.773438 1744.855469 154.421875 1744.480469 155.070312 C 1744.386719 155.214844 1744.296875 155.359375 1744.207031 155.503906 C 1743.828125 156.117188 1743.449219 156.730469 1743.054688 157.34375 C 1742.605469 158.027344 1742.152344 158.710938 1741.703125 159.398438 C 1740.785156 160.765625 1739.828125 162.097656 1738.859375 163.414062 C 1738.371094 164.0625 1737.882812 164.710938 1737.363281 165.359375 C 1736.859375 166.007812 1736.335938 166.640625 1735.8125 167.269531 C 1735.34375 167.847656 1734.875 168.402344 1734.371094 168.960938 C 1732.75 170.871094 1731.019531 172.730469 1729.21875 174.53125 C 1727.992188 175.753906 1726.730469 176.945312 1725.433594 178.117188 C 1724.714844 178.765625 1723.996094 179.394531 1723.273438 180.007812 C 1723.253906 180.027344 1723.253906 180.027344 1723.238281 180.042969 L 1721.957031 181.125 L 809.148438 959.132812 C 789.90625 975.546875 766.320312 983.5625 742.882812 983.5625 C 713.964844 983.5625 685.246094 971.367188 665.03125 947.636719 C 628.402344 904.667969 633.535156 840.148438 676.507812 803.519531 L 938.472656 580.253906 L 107.21875 593.855469 C 105.683594 593.929688 104.15625 593.964844 102.640625 593.964844 C 48.246094 593.964844 3.007812 551.082031 0.59375 496.203125 C -1.875 439.8125 41.835938 392.066406 98.246094 389.597656 L 1096.519531 368.644531 C 1138.640625 364.933594 1176.550781 328 1176.550781 285.550781 C 1176.550781 240.777344 1140.261719 204.476562 1095.472656 204.476562 L 455.871094 204.476562 C 427.640625 204.476562 402.074219 193.035156 383.585938 174.53125 C 365.082031 156.027344 353.644531 130.480469 353.644531 102.246094 C 353.644531 45.78125 399.40625 0 455.871094 0 L 1656.882812 0 L 1659.691406 0.0351562 C 1661.402344 0.0898438 1663.113281 0.179688 1664.808594 0.308594 C 1664.878906 0.308594 1664.933594 0.324219 1664.988281 0.324219 C 1666.664062 0.449219 1668.320312 0.628906 1669.960938 0.828125 L 1670.519531 0.902344 C 1674.953125 1.496094 1679.347656 2.378906 1683.671875 3.550781 C 1684.535156 3.785156 1685.417969 4.035156 1686.285156 4.289062 C 1688.878906 5.082031 1691.472656 5.964844 1694.011719 6.953125 C 1694.859375 7.28125 1695.707031 7.621094 1696.554688 7.964844 L 1705.707031 12.359375 C 1706.425781 12.757812 1707.128906 13.152344 1707.8125 13.550781 L 1710.390625 15.082031 C 1710.949219 15.421875 1711.488281 15.765625 1712.03125 16.105469 L 1714.15625 17.511719 C 1715.488281 18.414062 1716.804688 19.351562 1718.101562 20.304688 L 1721.957031 23.351562 C 1722.535156 23.820312 1723.09375 24.289062 1723.652344 24.789062 L 1729.21875 29.945312 C 1730.445312 31.167969 1731.632812 32.429688 1732.804688 33.726562 C 1733.453125 34.449219 1734.082031 35.167969 1734.695312 35.890625 C 1734.714844 35.90625 1734.714844 35.90625 1734.730469 35.925781 C 1734.75 35.960938 1734.785156 35.980469 1734.804688 36.015625 C 1735.289062 36.59375 1735.777344 37.167969 1736.246094 37.746094 C 1737.238281 38.953125 1738.191406 40.195312 1739.128906 41.457031 C 1740.515625 43.332031 1741.832031 45.242188 1743.074219 47.167969 C 1743.847656 48.375 1744.585938 49.582031 1745.289062 50.808594 C 1746.28125 52.484375 1747.21875 54.195312 1748.082031 55.90625 C 1748.425781 56.574219 1748.765625 57.242188 1749.074219 57.925781 C 1749.308594 58.390625 1749.523438 58.859375 1749.738281 59.328125 C 1749.972656 59.835938 1750.207031 60.355469 1750.441406 60.878906 C 1751.21875 62.609375 1751.921875 64.339844 1752.566406 66.085938 C 1752.75 66.554688 1752.929688 67.003906 1753.089844 67.472656 C 1753.34375 68.175781 1753.59375 68.878906 1753.828125 69.582031 C 1754.316406 71.003906 1754.75 72.429688 1755.164062 73.851562 C 1755.324219 74.410156 1755.484375 74.96875 1755.632812 75.527344 C 1755.863281 76.390625 1756.082031 77.273438 1756.296875 78.140625 C 1756.460938 78.824219 1756.621094 79.527344 1756.785156 80.210938 C 1757.578125 83.851562 1758.171875 87.527344 1758.566406 91.203125 C 1758.621094 91.707031 1758.675781 92.230469 1758.710938 92.734375 C 1758.820312 93.851562 1758.910156 94.96875 1758.980469 96.085938 C 1759 96.535156 1759.035156 96.984375 1759.054688 97.4375 C 1759.089844 98.15625 1759.109375 98.878906 1759.125 99.617188 C 1759.144531 100.460938 1759.164062 101.328125 1759.164062 102.191406 ");
const LETRAS = [{"d": "M 67.890625 4.0625 C 48.160156 4.0625 33.117188 -1.0625 22.765625 -11.3125 C 12.421875 -21.5625 7.25 -36.550781 7.25 -56.28125 L 7.25 -69.046875 L 44.09375 -69.046875 L 44.09375 -56.28125 C 44.09375 -48.351562 45.878906 -41.773438 49.453125 -36.546875 C 53.035156 -31.328125 59.179688 -28.71875 67.890625 -28.71875 C 74.660156 -28.71875 79.832031 -30.703125 83.40625 -34.671875 C 86.988281 -38.640625 88.78125 -44.003906 88.78125 -50.765625 L 88.78125 -64.40625 C 88.78125 -70.976562 87.570312 -76.148438 85.15625 -79.921875 C 82.738281 -83.703125 79.5 -86.75 75.4375 -89.0625 C 71.375 -91.382812 64.21875 -94.867188 53.96875 -99.515625 C 43.71875 -104.148438 35.492188 -108.789062 29.296875 -113.4375 C 23.109375 -118.082031 18.414062 -123.785156 15.21875 -130.546875 C 12.03125 -137.316406 10.4375 -145.832031 10.4375 -156.09375 L 10.4375 -168.265625 C 10.4375 -184.328125 15.609375 -196.851562 25.953125 -205.84375 C 36.304688 -214.832031 50.09375 -219.328125 67.3125 -219.328125 C 86.070312 -219.328125 100.382812 -214.101562 110.25 -203.65625 C 120.113281 -193.21875 124.945312 -178.8125 124.75 -160.4375 L 124.75 -149.125 L 89.359375 -149.125 L 89.359375 -160.4375 C 89.359375 -177.84375 82.007812 -186.546875 67.3125 -186.546875 C 60.925781 -186.546875 56.085938 -184.851562 52.796875 -181.46875 C 49.515625 -178.082031 47.875 -173.679688 47.875 -168.265625 L 47.875 -156.09375 C 47.875 -150.863281 48.984375 -146.65625 51.203125 -143.46875 C 53.429688 -140.28125 56.140625 -137.765625 59.328125 -135.921875 C 62.523438 -134.085938 67.503906 -131.71875 74.265625 -128.8125 C 86.648438 -123.78125 96.5625 -118.457031 104 -112.84375 C 111.445312 -107.238281 117.054688 -100.566406 120.828125 -92.828125 C 124.609375 -85.097656 126.5 -75.53125 126.5 -64.125 L 126.5 -50.1875 C 126.5 -33.363281 121.175781 -20.113281 110.53125 -10.4375 C 99.894531 -0.769531 85.679688 4.0625 67.890625 4.0625 Z M 67.890625 4.0625 ", "x": 1.13, "y": 231.33}, {"d": "M 143.609375 0 L 105.3125 0 L 97.484375 -42.0625 L 48.453125 -42.0625 L 40.625 0 L 2.328125 0 L 48.15625 -215.5625 L 97.765625 -215.5625 Z M 69.921875 -156.375 L 54.546875 -74.5625 L 91.390625 -74.5625 L 76.015625 -156.09375 L 73.40625 -174.359375 L 72.828125 -174.359375 Z M 69.921875 -156.375 ", "x": 132.55, "y": 231.33}, {"d": "M 52.515625 0 L 15.375 0 L 15.375 -215.5625 L 54.546875 -215.5625 L 96.609375 -99.515625 L 103.28125 -78.328125 L 103.859375 -78.328125 L 103.28125 -101.546875 L 103.28125 -215.5625 L 140.421875 -215.5625 L 140.421875 0 L 101.25 0 L 59.1875 -115.46875 L 52.515625 -136.65625 L 51.9375 -136.65625 L 52.515625 -113.734375 Z M 52.515625 0 ", "x": 278.48, "y": 231.33}, {"d": "M 15.375 0 L 15.375 -215.5625 L 70.203125 -215.5625 C 92.835938 -215.5625 109.179688 -208.890625 119.234375 -195.546875 C 129.296875 -182.203125 134.328125 -160.539062 134.328125 -130.5625 L 134.328125 -85 C 134.328125 -55.019531 129.296875 -33.359375 119.234375 -20.015625 C 109.179688 -6.671875 92.9375 0 70.5 0 Z M 66.4375 -32.78125 C 76.882812 -32.78125 84.570312 -36.164062 89.5 -42.9375 C 94.4375 -49.707031 96.90625 -61.796875 96.90625 -79.203125 L 96.90625 -136.359375 C 96.90625 -153.765625 94.4375 -165.851562 89.5 -172.625 C 84.570312 -179.394531 76.882812 -182.78125 66.4375 -182.78125 L 52.796875 -182.78125 L 52.796875 -32.78125 Z M 66.4375 -32.78125 ", "x": 434.27, "y": 231.33}, {"d": "M 67.890625 4.0625 C 48.160156 4.0625 33.117188 -1.0625 22.765625 -11.3125 C 12.421875 -21.5625 7.25 -36.550781 7.25 -56.28125 L 7.25 -69.046875 L 44.09375 -69.046875 L 44.09375 -56.28125 C 44.09375 -48.351562 45.878906 -41.773438 49.453125 -36.546875 C 53.035156 -31.328125 59.179688 -28.71875 67.890625 -28.71875 C 74.660156 -28.71875 79.832031 -30.703125 83.40625 -34.671875 C 86.988281 -38.640625 88.78125 -44.003906 88.78125 -50.765625 L 88.78125 -64.40625 C 88.78125 -70.976562 87.570312 -76.148438 85.15625 -79.921875 C 82.738281 -83.703125 79.5 -86.75 75.4375 -89.0625 C 71.375 -91.382812 64.21875 -94.867188 53.96875 -99.515625 C 43.71875 -104.148438 35.492188 -108.789062 29.296875 -113.4375 C 23.109375 -118.082031 18.414062 -123.785156 15.21875 -130.546875 C 12.03125 -137.316406 10.4375 -145.832031 10.4375 -156.09375 L 10.4375 -168.265625 C 10.4375 -184.328125 15.609375 -196.851562 25.953125 -205.84375 C 36.304688 -214.832031 50.09375 -219.328125 67.3125 -219.328125 C 86.070312 -219.328125 100.382812 -214.101562 110.25 -203.65625 C 120.113281 -193.21875 124.945312 -178.8125 124.75 -160.4375 L 124.75 -149.125 L 89.359375 -149.125 L 89.359375 -160.4375 C 89.359375 -177.84375 82.007812 -186.546875 67.3125 -186.546875 C 60.925781 -186.546875 56.085938 -184.851562 52.796875 -181.46875 C 49.515625 -178.082031 47.875 -173.679688 47.875 -168.265625 L 47.875 -156.09375 C 47.875 -150.863281 48.984375 -146.65625 51.203125 -143.46875 C 53.429688 -140.28125 56.140625 -137.765625 59.328125 -135.921875 C 62.523438 -134.085938 67.503906 -131.71875 74.265625 -128.8125 C 86.648438 -123.78125 96.5625 -118.457031 104 -112.84375 C 111.445312 -107.238281 117.054688 -100.566406 120.828125 -92.828125 C 124.609375 -85.097656 126.5 -75.53125 126.5 -64.125 L 126.5 -50.1875 C 126.5 -33.363281 121.175781 -20.113281 110.53125 -10.4375 C 99.894531 -0.769531 85.679688 4.0625 67.890625 4.0625 Z M 67.890625 4.0625 ", "x": 579.62, "y": 231.33}, {"d": "M 76.890625 0 L 39.453125 0 L 39.453125 -181.625 L 1.734375 -181.625 L 1.734375 -215.5625 L 114.890625 -215.5625 L 114.890625 -181.625 L 76.890625 -181.625 Z M 76.890625 0 ", "x": 711.34, "y": 231.33}, {"d": "M 15.375 0 L 15.375 -215.5625 L 74.265625 -215.5625 C 93.035156 -215.5625 107.300781 -210.96875 117.0625 -201.78125 C 126.832031 -192.59375 131.71875 -179.003906 131.71875 -161.015625 L 131.71875 -144.484375 C 131.71875 -132.679688 129.203125 -122.910156 124.171875 -115.171875 C 119.140625 -107.441406 112.082031 -102.316406 103 -99.796875 L 103 -99.515625 C 111.113281 -97.578125 117.347656 -92.785156 121.703125 -85.140625 C 126.054688 -77.503906 128.617188 -67.882812 129.390625 -56.28125 L 131.140625 -27.859375 C 132.109375 -14.890625 133.847656 -5.601562 136.359375 0 L 98.640625 0 C 96.898438 -6.769531 95.253906 -17.988281 93.703125 -33.65625 L 91.671875 -60.640625 C 90.898438 -67.796875 88.578125 -73.160156 84.703125 -76.734375 C 80.835938 -80.316406 75.234375 -82.109375 67.890625 -82.109375 L 52.796875 -82.109375 L 52.796875 0 Z M 69.921875 -113.15625 C 86.171875 -113.15625 94.296875 -122.335938 94.296875 -140.703125 L 94.296875 -158.703125 C 94.296875 -175.140625 86.941406 -183.359375 72.234375 -183.359375 L 52.796875 -183.359375 L 52.796875 -113.15625 Z M 69.921875 -113.15625 ", "x": 827.68, "y": 231.33}, {"d": "M 52.796875 0 L 15.375 0 L 15.375 -215.5625 L 52.796875 -215.5625 Z M 52.796875 0 ", "x": 967.51, "y": 231.33}, {"d": "M 15.375 0 L 15.375 -215.5625 L 70.203125 -215.5625 C 92.835938 -215.5625 109.179688 -208.890625 119.234375 -195.546875 C 129.296875 -182.203125 134.328125 -160.539062 134.328125 -130.5625 L 134.328125 -85 C 134.328125 -55.019531 129.296875 -33.359375 119.234375 -20.015625 C 109.179688 -6.671875 92.9375 0 70.5 0 Z M 66.4375 -32.78125 C 76.882812 -32.78125 84.570312 -36.164062 89.5 -42.9375 C 94.4375 -49.707031 96.90625 -61.796875 96.90625 -79.203125 L 96.90625 -136.359375 C 96.90625 -153.765625 94.4375 -165.851562 89.5 -172.625 C 84.570312 -179.394531 76.882812 -182.78125 66.4375 -182.78125 L 52.796875 -182.78125 L 52.796875 -32.78125 Z M 66.4375 -32.78125 ", "x": 1035.69, "y": 231.33}, {"d": "M 114.3125 0 L 15.375 0 L 15.375 -215.5625 L 113.15625 -215.5625 L 113.15625 -182.484375 L 52.796875 -182.484375 L 52.796875 -126.203125 L 105.609375 -126.203125 L 105.609375 -93.703125 L 52.796875 -93.703125 L 52.796875 -33.359375 L 114.3125 -33.359375 Z M 114.3125 0 ", "x": 1181.04, "y": 231.33}, {"d": "M 35.71875 -0.375 L 40 -0.375 C 38.664062 2.34375 36.609375 4.472656 33.828125 6.015625 C 30.648438 7.785156 26.78125 8.671875 22.21875 8.671875 C 17.789062 8.671875 13.96875 7.921875 10.75 6.421875 C 7.539062 4.929688 5.148438 2.726562 3.578125 -0.1875 C 2.003906 -3.101562 1.21875 -6.273438 1.21875 -9.703125 C 1.21875 -13.472656 2.109375 -16.984375 3.890625 -20.234375 C 5.679688 -23.484375 8.125 -25.921875 11.21875 -27.546875 C 14.3125 -29.179688 17.847656 -30 21.828125 -30 C 25.203125 -30 28.203125 -29.335938 30.828125 -28.015625 C 33.460938 -26.703125 35.472656 -24.835938 36.859375 -22.421875 C 38.242188 -20.003906 38.9375 -17.363281 38.9375 -14.5 C 38.9375 -11.082031 37.882812 -7.992188 35.78125 -5.234375 C 33.144531 -1.742188 29.757812 0 25.625 0 C 24.519531 0 23.6875 -0.191406 23.125 -0.578125 C 22.5625 -0.972656 22.1875 -1.546875 22 -2.296875 C 20.414062 -0.765625 18.59375 0 16.53125 0 C 14.300781 0 12.453125 -0.765625 10.984375 -2.296875 C 9.515625 -3.835938 8.78125 -5.878906 8.78125 -8.421875 C 8.78125 -11.566406 9.664062 -14.441406 11.4375 -17.046875 C 13.582031 -20.210938 16.332031 -21.796875 19.6875 -21.796875 C 22.070312 -21.796875 23.832031 -20.882812 24.96875 -19.0625 L 25.46875 -21.296875 L 30.78125 -21.296875 L 27.75 -6.875 C 27.5625 -5.96875 27.46875 -5.378906 27.46875 -5.109375 C 27.46875 -4.773438 27.539062 -4.519531 27.6875 -4.34375 C 27.84375 -4.175781 28.03125 -4.09375 28.25 -4.09375 C 28.882812 -4.09375 29.710938 -4.484375 30.734375 -5.265625 C 32.097656 -6.285156 33.203125 -7.648438 34.046875 -9.359375 C 34.898438 -11.078125 35.328125 -12.859375 35.328125 -14.703125 C 35.328125 -17.992188 34.132812 -20.75 31.75 -22.96875 C 29.363281 -25.1875 26.03125 -26.296875 21.75 -26.296875 C 18.113281 -26.296875 15.03125 -25.554688 12.5 -24.078125 C 9.976562 -22.597656 8.078125 -20.515625 6.796875 -17.828125 C 5.523438 -15.140625 4.890625 -12.335938 4.890625 -9.421875 C 4.890625 -6.597656 5.601562 -4.023438 7.03125 -1.703125 C 8.457031 0.609375 10.457031 2.296875 13.03125 3.359375 C 15.613281 4.429688 18.566406 4.96875 21.890625 4.96875 C 25.097656 4.96875 27.851562 4.519531 30.15625 3.625 C 32.457031 2.738281 34.3125 1.40625 35.71875 -0.375 Z M 13.984375 -8.640625 C 13.984375 -6.941406 14.328125 -5.6875 15.015625 -4.875 C 15.710938 -4.070312 16.570312 -3.671875 17.59375 -3.671875 C 18.351562 -3.671875 19.066406 -3.859375 19.734375 -4.234375 C 20.242188 -4.503906 20.75 -4.929688 21.25 -5.515625 C 21.957031 -6.328125 22.566406 -7.515625 23.078125 -9.078125 C 23.597656 -10.648438 23.859375 -12.113281 23.859375 -13.46875 C 23.859375 -14.976562 23.503906 -16.140625 22.796875 -16.953125 C 22.097656 -17.765625 21.210938 -18.171875 20.140625 -18.171875 C 18.992188 -18.171875 17.929688 -17.722656 16.953125 -16.828125 C 15.972656 -15.941406 15.234375 -14.671875 14.734375 -13.015625 C 14.234375 -11.367188 13.984375 -9.910156 13.984375 -8.640625 Z M 13.984375 -8.640625 ", "x": 1313.55, "y": 35.8}].map(l => ({ ...l, p: new Path2D(l.d) }));
const SW = 1759, SH = 984, EW = 1353.5, EH = 230;   // tamanho da seta e da escrita, em unidades do desenho

const lim = x => Math.max(0, Math.min(1, x));
const fase = (t, ini, dur) => lim((t - ini) / dur);
// Curvas de movimento: x1,y1,x2,y2 como no cubic-bezier do CSS
const curva = (x1, y1, x2, y2) => x => {
  if (x <= 0) return 0; if (x >= 1) return 1;
  const b = (a, d, u) => 3 * a * u * (1 - u) * (1 - u) + 3 * d * u * u * (1 - u) + u * u * u;
  let lo = 0, hi = 1; for (let i = 0; i < 22; i++) { const m = (lo + hi) / 2; b(x1, x2, m) < x ? lo = m : hi = m; }
  return b(y1, y2, (lo + hi) / 2);
};
const assenta = curva(.16, 1, .3, 1);      // chega rápido e pousa bem devagar
const desenha = curva(.45, 0, .12, 1);     // parte macio e pousa devagar
const passa = curva(.6, 0, .2, 1);         // sai de um lugar e assenta no outro
const acende = curva(.35, 0, .35, 1);      // transparência
const mix = (a, b, x) => a + (b - a) * x;

const FIM = 4270;
const ESQUELETO = [[[455, 102], [1657, 102], [743, 881]], [[102, 492], [1200, 470]]];   // eixo das barras da seta
const ONDAS = [[2800, '#1d1d1d'], [2920, '#3a3a3a'], [3040, '#6a6a6a']];   // início e tom de cada silhueta
const ritmoOnda = x => x < .5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2;
const tela = document.createElement('div'), cv = document.createElement('canvas');
let c = cv.getContext('2d');

function traco(pontos, total, p, larg) {
  if (p <= 0) return;
  c.lineWidth = larg; c.setLineDash([total * p, total * 2]);
  c.beginPath(); pontos.forEach(([x, y], i) => i ? c.lineTo(x, y) : c.moveTo(x, y)); c.stroke();
}
// A seta se desenha num traço só: barra de cima, ponta, perna. A barra do meio vem junto.
function setaDesenhando(t) {
  const p = desenha(fase(t, 80, 1150)), m = desenha(fase(t, 200, 1010));
  const eixo = x => 491.8 - (x - 102.6) * .02115;
  c.save(); c.clip(SETA);
  c.strokeStyle = c.fillStyle = '#fff'; c.lineCap = 'round'; c.lineJoin = 'round';
  traco([[455, 102], [1657, 102], [743, 881]], 2403, p, 206);
  traco([[102, eixo(102)], [1330, eixo(1330)]], 1228.3, m, 206);
  // Curva do encaixe: arredonda o canto entre a barra de cima e a perna conforme o traço passa,
  // e desliza até a posição do desenho oficial quando a barra do meio encosta.
  const canto = acende(fase(p, .6, .18)), encosta = acende(fase(m, .84, .12));
  if (canto > 0) {
    const raio = 82 * canto, vx = mix(1382 - raio / Math.tan(.3525), 1095.5, encosta), vy = 204.5 + raio;
    c.setLineDash([]); c.beginPath(); c.moveTo(1400, 190); c.lineTo(vx, 190); c.lineTo(vx, 204.5);
    c.arc(vx, vy, raio, -Math.PI / 2, encosta > 0 ? Math.PI / 2 : .8655);
    if (encosta > 0) { c.lineTo(vx, 380); c.lineTo(1230, 380); } else c.lineTo(vx + raio * .648 + 60, vy + raio * .761 + 40);
    c.closePath(); c.fill();
  }
  c.restore();
}
function quadro(t) {
  const W = tela.clientWidth, H = tela.clientHeight, dpr = Math.min(devicePixelRatio || 1, 2);
  if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
  c.setTransform(dpr, 0, 0, dpr, 0, 0); c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1;
  c.clearRect(0, 0, W, H);
  if (t >= FIM) return;
  c.fillStyle = '#000'; c.fillRect(0, 0, W, H);

  // Tela larga (computador): logo horizontal oficial, pequena e no centro. Tela em pé (celular): seta em cima, escrita embaixo.
  const larga = W > H * 1.1;
  let s0, se, xE, yE, setaX, setaY, recuo;
  if (larga) {
    const u = Math.max(180, Math.min(W * .2, 300)) / 1700;      // medidas da prancha horizontal do arquivo oficial
    s0 = u * .1843; se = u; xE = W / 2 - 439.5 * u; yE = H / 2 - 119 * u;
    setaX = W / 2 - 688 * u; setaY = H / 2 + 20 * u; recuo = 14;
  } else {
    const gw = Math.min(W * .66, 340), vao = gw * .094;
    s0 = gw * .42 / SW; se = gw / EW; const topo = (H - (SH * s0 + vao + EH * se)) / 2;
    xE = (W - gw) / 2; yE = topo + SH * s0 + vao; setaX = W / 2; setaY = topo + SH * s0 / 2; recuo = 26;
  }

  // Escrita: letra por letra, puxada pela passagem da seta
  LETRAS.forEach((l, i) => {
    const ini = 640 + i * 65, e = assenta(fase(t, ini, 1300)), f = passa(fase(t, larga ? 2060 + i * 24 : 2130 + (LETRAS.length - 1 - i) * 22, larga ? 300 : 380));
    const a = acende(fase(t, ini, 620)) * (1 - f); if (a <= 0) return;
    c.save(); c.globalAlpha = a; c.fillStyle = '#fff';
    c.translate(xE - recuo * (1 - e) + (larga ? 10 : -14) * f, yE);
    c.scale(se, se); c.translate(l.x - 8, l.y - 5.5); c.fill(l.p); c.restore();
  });

  // Seta: embalo na chegada, vai ao centro e fica parada ali. Contrai de leve antes de soltar as silhuetas.
  const chega = assenta(fase(t, 80, 1700)), centro = passa(fase(t, 2220, 640));
  const contrai = acende(fase(t, 2520, 300)) * (1 - passa(fase(t, 2800, 520)));
  const cx = mix(setaX - SW * s0 * .38 * (1 - chega), W / 2, centro), cy = mix(setaY, H / 2, centro);
  const diag = Math.hypot(W, H), cresce = 1.9 * Math.max(W, H * .9) / (SW * s0);

  // Silhueta da logo, sempre no mesmo centro. Só engorda no fim, para fechar os vãos da seta e cobrir a tela.
  const silhueta = (p, base = 1) => {
    const e = s0 * base * Math.pow(cresce, p), folga = Math.pow(p, larga ? 11 : 6) * diag * .5 / e;
    c.save(); c.translate(cx, cy); c.scale(e, e); c.translate(-SW / 2, -SH / 2);
    c.fill(SETA);
    if (folga > .5) {
      c.lineCap = c.lineJoin = 'round'; c.lineWidth = 2 * (102 + folga); c.setLineDash([]);
      ESQUELETO.forEach(l => { c.beginPath(); l.forEach(([x, y], i) => i ? c.lineTo(x, y) : c.moveTo(x, y)); c.stroke(); });
    }
    c.restore();
  };

  // 1) silhuetas saem de trás da logo, uma após a outra
  ONDAS.forEach(([ini, cor]) => {
    const p = ritmoOnda(fase(t, ini, 940)); if (p <= 0) return;
    c.fillStyle = c.strokeStyle = cor; silhueta(p);
  });
  // 2) por último cresce a própria logo, no mesmo centro
  const g = ritmoOnda(fase(t, 3140, 860)), base = 1 - .1 * contrai;
  c.fillStyle = c.strokeStyle = '#fff';
  if (t < 1240) { c.save(); c.translate(cx, cy); c.scale(s0, s0); c.translate(-SW / 2, -SH / 2); setaDesenhando(t); c.restore(); }
  else silhueta(g, base);
  // 3) quando ela já toma a tela, o branco se dissolve e o sistema aparece dentro da mesma silhueta
  const f = fase(t, 3700, 560), some = acende(f);
  if (some > 0) recorta(W, H, dpr, () => silhueta(g, base), some);
}
// Desenha a silhueta numa tela auxiliar e recorta a principal com transparência uniforme
const aux = document.createElement('canvas'), ax = aux.getContext('2d');
function recorta(W, H, dpr, desenha, alfa) {
  if (aux.width !== cv.width || aux.height !== cv.height) { aux.width = cv.width; aux.height = cv.height; }
  const principal = c; c = ax;
  c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H); c.fillStyle = c.strokeStyle = '#000'; desenha();
  c = principal; c.save(); c.globalCompositeOperation = 'destination-out'; c.globalAlpha = alfa;
  c.setTransform(1, 0, 0, 1, 0, 0); c.drawImage(aux, 0, 0); c.restore();
}

// ---------- Som: um único swoosh, quase imperceptível, do começo ao fim, que desemboca no acorde ----------
function sonoriza(ac, saida, t0, esc) {
  const T = ms => t0 + ms * esc / 1000, sr = ac.sampleRate;
  const n = Math.floor(sr * 3.2), imp = ac.createBuffer(2, n, sr), ar = ac.createBuffer(2, sr * 4, sr);
  for (let ch = 0; ch < 2; ch++) {
    const d = imp.getChannelData(ch); let lp = 0; for (let k = 0; k < n; k++) { lp += .18 * ((Math.random() * 2 - 1) - lp); d[k] = lp * Math.pow(1 - k / n, 3.5); }
    const e = ar.getChannelData(ch); let a = 0, b = 0; for (let k = 0; k < e.length; k++) { const w = Math.random() * 2 - 1; a = .99765 * a + w * .099; b = .963 * b + w * .2965; e[k] = (a + b + w * .18) * .2; }
  }
  const sala = ac.createConvolver(); sala.buffer = imp; const molhado = ac.createGain(); molhado.gain.value = .5; sala.connect(molhado).connect(saida);

  // swoosh: uma leve brisa na entrada, quase some na pausa e cresce com a transição
  const pontos = [[0, 0, 180], [560, .58, 520], [1600, .05, 240], [2300, .05, 220], [3440, 1, 760], [4900, 0, 170]];
  const N = 300, fim = 4900, vol = new Float32Array(N), tom = new Float32Array(N);
  for (let k = 0; k < N; k++) {
    const ms = k / (N - 1) * fim; let q = 0; while (q < pontos.length - 2 && ms > pontos[q + 1][0]) q++;
    const [t1, v1, f1] = pontos[q], [t2, v2, f2] = pontos[q + 1], x = .5 - Math.cos(Math.PI * (ms - t1) / (t2 - t1)) / 2;
    vol[k] = (v1 + (v2 - v1) * x) * .1; tom[k] = f1 * Math.pow(f2 / f1, x);
  }
  const f = ac.createBufferSource(), agudo = ac.createBiquadFilter(), agudo2 = ac.createBiquadFilter(), seco = ac.createGain(), lado = ac.createStereoPanner(), grave = ac.createBiquadFilter(), g = ac.createGain();
  f.buffer = ar; f.loop = true; [agudo, agudo2].forEach(z => { z.type = 'lowpass'; z.Q.value = -3; z.frequency.setValueCurveAtTime(tom, T(0), fim * esc / 1000); }); grave.type = 'highpass'; grave.frequency.value = 130;
  // mais sala do que som direto: soa distante, como ar passando, e não como chiado
  seco.gain.value = .45; lado.pan.setValueAtTime(-.35, T(0)); lado.pan.linearRampToValueAtTime(.35, T(fim));
  g.gain.setValueAtTime(0, 0); g.gain.setValueCurveAtTime(vol, T(0), fim * esc / 1000);
  f.connect(agudo).connect(agudo2).connect(grave).connect(g).connect(lado); lado.connect(seco).connect(saida); lado.connect(sala); f.start(T(0)); f.stop(T(fim) + .02);

  // acorde final: nasce de dentro do swoosh enquanto o sistema se abre
  const filtro = ac.createBiquadFilter(), a = ac.createGain(), q = T(3460); filtro.type = 'lowpass'; filtro.Q.value = .4;
  filtro.frequency.setValueAtTime(250, q); filtro.frequency.exponentialRampToValueAtTime(1500, q + .5); filtro.frequency.exponentialRampToValueAtTime(320, q + 6);
  a.gain.setValueAtTime(.0001, q); a.gain.exponentialRampToValueAtTime(.065, q + .4); a.gain.exponentialRampToValueAtTime(.0001, q + 6.7);   // cauda longa
  [110, 164.81, 220, 329.63].forEach(hz => [-5, 5].forEach(d => { const o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.value = hz; o.detune.value = d; o.connect(filtro); o.start(q); o.stop(q + 6.8); }));
  filtro.connect(a); a.connect(saida); a.connect(sala);
}
const hoje = () => { const d = new Date(); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
const jaTocou = () => { try { return localStorage.getItem(CHAVE) === hoje(); } catch { return false; } };
const marcar = () => { try { localStorage.setItem(CHAVE, hoje()); } catch { /* sem armazenamento */ } };

// O som só sai se o navegador já liberar; se bloquear, a abertura roda muda (nada fica agendado para depois).
async function ligarSom() {
  try {
    const ac = new (window.AudioContext || window.webkitAudioContext)();
    await Promise.race([ac.resume(), new Promise((ok) => setTimeout(ok, 120))]);
    if (ac.state !== 'running') { ac.close(); return null; }
    const faixa = ac.createGain(), limite = ac.createDynamicsCompressor();
    faixa.connect(limite).connect(ac.destination);
    sonoriza(ac, faixa, ac.currentTime + .03, K);
    const desliga = () => { if (ac.state !== 'closed') ac.close(); };
    setTimeout(desliga, 3460 * K + 7000);
    return () => { faixa.gain.setTargetAtTime(0, ac.currentTime, .05); setTimeout(desliga, 400); };
  } catch { return null; }
}

let tocando = false;
async function abrir() {
  tocando = true; marcar();
  tela.className = 'abertura';
  tela.setAttribute('aria-hidden', 'true');
  tela.style.cssText = 'position:fixed;inset:0;z-index:9999;overflow:hidden;cursor:pointer;background:#000';
  cv.style.cssText = 'display:block;width:100%;height:100%';
  tela.replaceChildren(cv);
  document.body.appendChild(tela);

  let raf = 0, saindo = false, calar = null;
  const remover = () => { cancelAnimationFrame(raf); tela.remove(); tocando = false; };
  const pular = () => {
    if (saindo) return; saindo = true; calar?.();
    tela.animate({ opacity: [1, 0] }, { duration: 300, fill: 'forwards' }).onfinish = remover;
  };
  tela.onclick = pular;
  tela.getAnimations().forEach((a) => a.cancel());

  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {   // sem movimento: logo parada e esmaece
    quadro(1900); tela.style.background = 'transparent';
    setTimeout(pular, 900);
    return;
  }
  calar = await ligarSom();
  if (saindo) return calar?.();
  const ini = performance.now();
  const passo = (agora) => {
    const t = Math.max(0, agora - ini) / K;
    if (t >= FIM) return remover();
    quadro(t);
    tela.style.background = 'transparent';   // a partir daqui o preto é do canvas, que se recorta para mostrar o sistema
    raf = requestAnimationFrame(passo);
  };
  raf = requestAnimationFrame(passo);
}

// Vale a primeira vez que a tela aparece no dia: ao carregar ou ao voltar para um app que ficou aberto.
function talvezAbrir() {
  if (tocando || document.visibilityState !== 'visible' || jaTocou()) return;
  abrir();
}
if (param) abrir(); else talvezAbrir();
document.addEventListener('visibilitychange', talvezAbrir);
