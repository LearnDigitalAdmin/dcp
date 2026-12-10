/* Nakuru County geography: IEBC codes and 2022 registered voters per ward (provisional denominator,
 * replace rv2022 with the 2027 register when IEBC publishes it). Villages are PARTY-MANAGED and provisional:
 * confirm locally; roots/special admins can add more at runtime. */
(function (root, factory) {
  const d = factory();
  if (typeof module === 'object' && module.exports) module.exports = d;
  else { root.DCPShared = root.DCPShared || {}; root.DCPShared.geoData = d; }
})(typeof self !== 'undefined' ? self : this, function () {
  return {
    version: 'iebc-2022-register', counties: [['032', 'Nakuru', [
      ['166', 'Molo', [['0826', 'Mariashoni', 9669], ['0827', 'Elburgon', 24416], ['0828', 'Turi', 15172], ['0829', 'Molo', 27770]]],
      ['167', 'Njoro', [['0830', 'Mau Narok', 22346], ['0831', 'Mauche', 17605], ['0832', 'Kihingo', 10237], ['0833', 'Nessuit', 9692], ['0834', 'Lare', 15498], ['0835', 'Njoro', 37896]]],
      ['168', 'Naivasha', [
        ['0836', 'Biashara', 11915, ['Kinamba', 'Kanamba', 'Mununga']],
        ['0837', 'Hells Gate', 27303, ['Mirera', 'Karagita']],
        ['0838', 'Lake View', 21194, ['Lake View', 'Kihoto', 'Kayole']],
        ['0839', 'Mai Mahiu', 21934, ['Mai Mahiu Town', 'Longonot', 'Kijabe', 'Satellite']],
        ['0840', 'Maiella', 15666, ['Maiella', 'Kongoni', 'Moi Ndabi', 'Ndabibi']],
        ['0841', 'Olkaria', 14768, ['Olkaria', 'Kamere', 'Kwa Muhia']],
        ['0842', 'Naivasha East', 15448, ['Munyu', 'Maraigushu']],
        ['0843', 'Viwandani', 28900, ['Sokoni']]]],
      ['169', 'Gilgil', [['0844', 'Gilgil', 29198], ['0845', 'Elementaita', 15370], ['0846', 'Mbaruk/Eburu', 21710], ['0847', 'Malewa West', 15009], ['0848', 'Murindati', 14367]]],
      ['170', 'Kuresoi South', [['0849', 'Amalo', 13110], ['0850', 'Keringet', 20736], ['0851', 'Kiptagich', 15226], ['0852', 'Tinet', 17096]]],
      ['171', 'Kuresoi North', [['0853', 'Kiptororo', 17603], ['0854', 'Nyota', 23206], ['0855', 'Sirikwa', 12828], ['0856', 'Kamara', 17026]]],
      ['172', 'Subukia', [['0857', 'Subukia', 19402], ['0858', 'Waseges', 15666], ['0859', 'Kabazi', 20531]]],
      ['173', 'Rongai', [['0860', 'Menengai West', 19389], ['0861', 'Soin', 14523], ['0862', 'Visoi', 20555], ['0863', 'Mosop', 19670], ['0864', 'Solai', 10488]]],
      ['174', 'Bahati', [['0865', 'Dundori', 15238], ['0866', 'Kabatini', 13154], ['0867', 'Kiamaina', 28983], ['0868', 'Lanet/Umoja', 19251], ['0869', 'Bahati', 20414]]],
      ['175', 'Nakuru Town West', [['0870', 'Barut', 6699], ['0871', 'London', 22421], ['0872', 'Kaptembwo', 37748], ['0873', 'Kapkures', 10590], ['0874', 'Rhoda', 14108], ['0875', 'Shaabab', 20561]]],
      ['176', 'Nakuru Town East', [['0876', 'Biashara', 33057], ['0877', 'Kivumbini', 14199], ['0878', 'Flamingo', 21919], ['0879', 'Menengai', 23804], ['0880', 'Nakuru East', 32572]]]
    ]]]
  };
});
